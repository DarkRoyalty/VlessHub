package com.art412.myvpn.connection

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class VpnStateMachineTest {
  @Test
  fun connectRequestIsIdempotentAndDoesNotReplaceActiveOperation() {
    val first = VpnStateMachine.reduce(
      VpnStatus(),
      VpnEvent.ConnectRequested("profile-a", 1L)
    )
    val repeated = VpnStateMachine.reduce(
      first.status,
      VpnEvent.ConnectRequested("profile-a", 1L)
    )
    val competing = VpnStateMachine.reduce(
      first.status,
      VpnEvent.ConnectRequested("profile-b", 2L)
    )

    assertEquals(VpnState.CONNECTING, first.status.state)
    assertTrue(repeated.accepted)
    assertFalse(repeated.changed)
    assertFalse(competing.accepted)
    assertEquals(1L, competing.status.operationId)
  }

  @Test
  fun runtimeMustBeReadyAndTunnelEstablishedBeforeConnected() {
    val connecting = VpnStatus(
      state = VpnState.CONNECTING,
      profileId = "profile-a",
      operationId = 7L
    )
    val incomplete = VpnStateMachine.reduce(
      connecting,
      VpnEvent.RuntimeReady("profile-a", 7L, engineReady = true, tunnelEstablished = false)
    )

    assertEquals(VpnState.ERROR, incomplete.status.state)
    assertEquals("VPN_ENGINE_NOT_READY", incomplete.status.safeErrorCode)
  }

  @Test
  fun readyAndNetworkUnavailableDuplicatesAreIdempotent() {
    val connecting = VpnStatus(
      state = VpnState.CONNECTING,
      profileId = "profile-a",
      operationId = 3L
    )
    val connected = VpnStateMachine.reduce(
      connecting,
      VpnEvent.RuntimeReady("profile-a", 3L, true, true)
    ).status
    val readyAgain = VpnStateMachine.reduce(
      connected,
      VpnEvent.RuntimeReady("profile-a", 3L, true, true)
    )
    val reconnecting = VpnStateMachine.reduce(
      connected,
      VpnEvent.NetworkUnavailable(3L)
    )
    val networkAgain = VpnStateMachine.reduce(
      reconnecting.status,
      VpnEvent.NetworkUnavailable(3L)
    )

    assertTrue(readyAgain.accepted)
    assertFalse(readyAgain.changed)
    assertEquals(VpnState.RECONNECTING, reconnecting.status.state)
    assertTrue(networkAgain.accepted)
    assertFalse(networkAgain.changed)
  }

  @Test
  fun staleOperationCannotChangeCurrentState() {
    val connecting = VpnStatus(
      state = VpnState.CONNECTING,
      profileId = "profile-a",
      operationId = 9L
    )
    val stale = VpnStateMachine.reduce(
      connecting,
      VpnEvent.RuntimeFailed(8L, "SOME_FAILURE")
    )

    assertFalse(stale.accepted)
    assertEquals(connecting, stale.status)
  }

  @Test
  fun runtimeFailureIsSanitizedAndDuplicateIsIdempotent() {
    val connecting = VpnStatus(
      state = VpnState.CONNECTING,
      profileId = "profile-a",
      operationId = 11L
    )
    val failed = VpnStateMachine.reduce(
      connecting,
      VpnEvent.RuntimeFailed(11L, "socket failed: token=secret")
    )
    val repeated = VpnStateMachine.reduce(
      failed.status,
      VpnEvent.RuntimeFailed(11L, "socket failed: token=secret")
    )

    assertEquals(VpnState.ERROR, failed.status.state)
    assertTrue(failed.status.safeErrorCode!!.matches(Regex("[A-Z0-9_]{1,48}")))
    assertFalse(failed.status.safeErrorCode!!.contains("secret", ignoreCase = true))
    assertTrue(repeated.accepted)
    assertFalse(repeated.changed)
  }

  @Test
  fun stopAndResetReturnToIdleAndIgnoreStaleStop() {
    val connecting = VpnStatus(
      state = VpnState.CONNECTING,
      profileId = "profile-a",
      operationId = 12L
    )
    val staleStop = VpnStateMachine.reduce(connecting, VpnEvent.StopCompleted(10L))
    val stopped = VpnStateMachine.reduce(connecting, VpnEvent.StopCompleted(12L))
    val repeatedStop = VpnStateMachine.reduce(stopped.status, VpnEvent.StopCompleted(12L))
    val reset = VpnStateMachine.reduce(
      VpnStatus(state = VpnState.ERROR, safeErrorCode = "FAIL"),
      VpnEvent.ResetError
    )

    assertFalse(staleStop.accepted)
    assertEquals(connecting, staleStop.status)
    assertEquals(VpnStatus(), stopped.status)
    assertTrue(repeatedStop.accepted)
    assertFalse(repeatedStop.changed)
    assertEquals(VpnStatus(), reset.status)
  }
}
