package com.art412.myvpn.connection

/**
 * Pure, deterministic VPN UI/lifecycle state reducer.
 *
 * This class does not start a tunnel, create a TUN interface, route traffic,
 * select transports, or retry connections. It only reduces authoritative
 * lifecycle observations into a safe application state.
 */
enum class VpnState {
  IDLE,
  CONNECTING,
  CONNECTED,
  RECONNECTING,
  ERROR
}

data class VpnStatus(
  val state: VpnState = VpnState.IDLE,
  val profileId: String? = null,
  val operationId: Long? = null,
  val safeErrorCode: String? = null
)

sealed interface VpnEvent {
  data class ConnectRequested(
    val profileId: String,
    val operationId: Long
  ) : VpnEvent

  data class RuntimeReady(
    val profileId: String,
    val operationId: Long,
    val engineReady: Boolean,
    val tunnelEstablished: Boolean
  ) : VpnEvent

  data class NetworkUnavailable(val operationId: Long) : VpnEvent

  /**
   * Reports that the already-owned runtime is healthy again.
   * It does not initiate a connection or change network routing.
   */
  data class RuntimeHealthConfirmed(
    val operationId: Long,
    val engineReady: Boolean,
    val tunnelEstablished: Boolean
  ) : VpnEvent

  data class RuntimeFailed(
    val operationId: Long,
    val safeErrorCode: String
  ) : VpnEvent

  data class StopCompleted(val operationId: Long) : VpnEvent

  data object ResetError : VpnEvent
}

data class VpnTransition(
  val status: VpnStatus,
  val accepted: Boolean,
  val changed: Boolean
)

object VpnStateMachine {
  private const val ERROR_RUNTIME_NOT_READY = "VPN_ENGINE_NOT_READY"
  private const val ERROR_NETWORK_UNAVAILABLE = "VPN_NETWORK_UNAVAILABLE"
  private const val ERROR_RUNTIME_FAILURE = "VPN_RUNTIME_FAILURE"

  fun reduce(current: VpnStatus, event: VpnEvent): VpnTransition {
    val next = when (event) {
      is VpnEvent.ConnectRequested -> when {
        event.profileId.isBlank() || event.operationId < 0L -> current
        current.state == VpnState.IDLE -> VpnStatus(
          state = VpnState.CONNECTING,
          profileId = event.profileId,
          operationId = event.operationId
        )
        current.state == VpnState.CONNECTING &&
          current.profileId == event.profileId &&
          current.operationId == event.operationId -> current
        else -> current
      }

      is VpnEvent.RuntimeReady -> {
        if (!matches(current, event.operationId) ||
          current.state != VpnState.CONNECTING ||
          current.profileId != event.profileId
        ) {
          current
        } else if (event.engineReady && event.tunnelEstablished) {
          current.copy(state = VpnState.CONNECTED, safeErrorCode = null)
        } else {
          current.copy(state = VpnState.ERROR, safeErrorCode = ERROR_RUNTIME_NOT_READY)
        }
      }

      is VpnEvent.NetworkUnavailable -> {
        if (matches(current, event.operationId) && current.state == VpnState.CONNECTED) {
          current.copy(state = VpnState.RECONNECTING, safeErrorCode = ERROR_NETWORK_UNAVAILABLE)
        } else {
          current
        }
      }

      is VpnEvent.RuntimeHealthConfirmed -> {
        if (!matches(current, event.operationId) || current.state != VpnState.RECONNECTING) {
          current
        } else if (event.engineReady && event.tunnelEstablished) {
          current.copy(state = VpnState.CONNECTED, safeErrorCode = null)
        } else {
          current.copy(state = VpnState.ERROR, safeErrorCode = ERROR_NETWORK_UNAVAILABLE)
        }
      }

      is VpnEvent.RuntimeFailed -> {
        if (matches(current, event.operationId) && current.state != VpnState.IDLE) {
          current.copy(
            state = VpnState.ERROR,
            safeErrorCode = sanitizeErrorCode(event.safeErrorCode)
          )
        } else {
          current
        }
      }

      is VpnEvent.StopCompleted -> {
        if (matches(current, event.operationId)) VpnStatus() else current
      }

      VpnEvent.ResetError -> {
        if (current.state == VpnState.ERROR) VpnStatus() else current
      }
    }

    val changed = next != current
    val accepted = changed || isIdempotentRepeat(current, event)
    return VpnTransition(status = next, accepted = accepted, changed = changed)
  }

  private fun matches(status: VpnStatus, operationId: Long): Boolean =
    status.operationId == operationId

  private fun isIdempotentRepeat(status: VpnStatus, event: VpnEvent): Boolean =
    when (event) {
      is VpnEvent.ConnectRequested ->
        status.state == VpnState.CONNECTING &&
          status.profileId == event.profileId &&
          status.operationId == event.operationId

      is VpnEvent.RuntimeReady ->
        event.engineReady && event.tunnelEstablished &&
          status.state == VpnState.CONNECTED &&
          status.profileId == event.profileId &&
          status.operationId == event.operationId

      is VpnEvent.NetworkUnavailable ->
        status.state == VpnState.RECONNECTING &&
          status.operationId == event.operationId &&
          status.safeErrorCode == ERROR_NETWORK_UNAVAILABLE

      is VpnEvent.RuntimeHealthConfirmed ->
        event.engineReady && event.tunnelEstablished &&
          status.state == VpnState.CONNECTED &&
          status.operationId == event.operationId

      is VpnEvent.RuntimeFailed ->
        status.state == VpnState.ERROR &&
          status.operationId == event.operationId &&
          status.safeErrorCode == sanitizeErrorCode(event.safeErrorCode)

      is VpnEvent.StopCompleted -> status == VpnStatus()
      VpnEvent.ResetError -> status.state == VpnState.IDLE
    }

  /**
   * Only stable, non-sensitive error identifiers are allowed into UI state.
   * Never pass exception messages, profile URIs, addresses, or credentials.
   */
  private fun sanitizeErrorCode(value: String): String {
    // Whitelist stable identifiers; never normalize arbitrary exception text
    // because it may contain addresses, profile data, or credentials.
    return when (value) {
      ERROR_RUNTIME_NOT_READY -> ERROR_RUNTIME_NOT_READY
      ERROR_NETWORK_UNAVAILABLE -> ERROR_NETWORK_UNAVAILABLE
      ERROR_RUNTIME_FAILURE -> ERROR_RUNTIME_FAILURE
      else -> ERROR_RUNTIME_FAILURE
    }
  }
}
