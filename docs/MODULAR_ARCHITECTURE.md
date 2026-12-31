# VlessHub modular architecture blueprint

Status: design baseline for the safe application foundation. This document does not define or implement a packet tunnel, proxy, traffic-routing, filtering-evasion, or automatic fallback mechanism.

## 1. Goals and boundaries

VlessHub should separate UI state, profile data, Android VPN permission/service lifecycle, network observations, and diagnostics. Components communicate through narrow Kotlin interfaces and immutable models. Sensitive profile material must never be copied into UI state or diagnostic events.

The current native module remains fail-closed: start reports VPN_ENGINE_NOT_READY, stop does not claim a running tunnel, and getStatus reports engine_not_ready. This blueprint does not change that behavior.

## 2. Proposed package layout

    com.art412.myvpn/
      presentation/
        connection/       # screen models and UI state mapping
        profiles/         # profile list/import presentation
      domain/
        model/            # profile identifiers and safe summaries
        connection/       # VPN state, events, transition reducer
        repository/       # repository contracts
      data/
        profile/          # encrypted profile repository implementation
        mapping/          # storage/domain mapping
      platform/
        vpn/              # permission and service lifecycle adapter
        network/          # connectivity observations only
      diagnostics/
        model/            # sanitized diagnostic records
        collector/        # aggregate measurements
      security/
        redaction/        # log and diagnostic redaction

The package layout is logical first; it does not require splitting the Android project into multiple Gradle modules immediately.

## 3. Dependency direction

- Presentation depends on domain contracts and immutable UI-safe models.
- Domain does not depend on Android, Expo, storage implementations, or UI frameworks.
- Data implements domain repository contracts.
- Platform adapts Android APIs to domain-facing interfaces.
- Diagnostics consumes sanitized observations and publishes aggregate measurements.
- No layer may expose raw profile secrets through logs, analytics, crash reports, or UI state.

## 4. Domain contracts

### Profile storage

    @JvmInline
    value class ProfileId(val value: String)

    data class ProfileSummary(
        val id: ProfileId,
        val name: String,
        val addressLabel: String,
        val port: Int,
        val securityLabel: String
    )

    interface ProfileRepository {
        fun observeProfiles(): Flow<List<ProfileSummary>>
        suspend fun getProfile(id: ProfileId): StoredProfile?
        suspend fun save(profile: StoredProfile): ProfileId
        suspend fun delete(id: ProfileId)
    }

    data class StoredProfile(
        val id: ProfileId?,
        val name: String,
        val secretPayload: ByteArray
    )

The summary type is safe for ordinary presentation. Secret payload is available only to the narrowly scoped repository/domain operation that needs it; it must not be serialized into UI state or logs. The existing Android Keystore AES-GCM storage remains the persistence implementation until separately tested.

### VPN state

    enum class VpnState {
        IDLE, CONNECTING, CONNECTED, RECONNECTING, ERROR
    }

    data class VpnStatus(
        val state: VpnState,
        val profileId: ProfileId? = null,
        val sinceEpochMillis: Long? = null,
        val safeErrorCode: String? = null
    )

    sealed interface VpnEvent {
        data object ConnectRequested : VpnEvent
        data object RuntimeStarted : VpnEvent
        data object RuntimeStopped : VpnEvent
        data object RecoverableFailure : VpnEvent
        data class Failed(val safeCode: String) : VpnEvent
        data object Reset : VpnEvent
    }

    interface VpnStatusRepository {
        val status: StateFlow<VpnStatus>
        suspend fun dispatch(event: VpnEvent)
    }

The state reducer must be deterministic and idempotent: repeating a terminal event must not duplicate cleanup or emit contradictory states. CONNECTED may only be published from an authoritative platform/runtime event; a timer, button press, or optimistic UI flag is never proof of a connection. With the current engine-not-ready implementation, the UI must continue to show that a VPN connection is unavailable.

### Platform lifecycle boundary

    interface VpnPermissionGateway {
        suspend fun hasPermission(): Boolean
        suspend fun requestPermission(): Boolean
    }

    interface VpnServiceLifecycle {
        val platformStatus: Flow<PlatformVpnStatus>
        suspend fun requestStop()
    }

    data class PlatformVpnStatus(
        val permissionGranted: Boolean,
        val serviceActive: Boolean,
        val engineReady: Boolean,
        val tunnelEstablished: Boolean
    )

This boundary reports platform facts and supports safe service shutdown. It is not a packet-engine contract and does not specify TUN creation, proxying, routing, or transport selection.

### Network observations

    enum class AccessNetworkKind { WIFI, CELLULAR, ETHERNET, OTHER, NONE }

    data class NetworkObservation(
        val kind: AccessNetworkKind,
        val validated: Boolean,
        val metered: Boolean
    )

    interface NetworkObservationSource {
        val observations: StateFlow<NetworkObservation>
    }

The observer is for user-visible diagnostics and detecting loss/restoration of ordinary connectivity. It must not select alternate routes, evade filtering, bind proxy sockets, or automatically recreate a tunnel.

### Diagnostics

    data class ConnectionQuality(
        val measuredAtEpochMillis: Long,
        val latencyMillis: Long?,
        val packetLossPercent: Float?,
        val sampleCount: Int,
        val stability: StabilityLevel
    )

    enum class StabilityLevel { UNKNOWN, STABLE, VARIABLE, UNSTABLE }

    interface DiagnosticsRepository {
        val quality: StateFlow<ConnectionQuality>
        suspend fun recordPassiveNetworkObservation(observation: NetworkObservation)
    }

Diagnostics must be opt-in where appropriate, bounded in frequency, and sanitized. Measurements must not inspect payload contents or alter routing. Do not retain server credentials, UUIDs, full share links, or raw packet data.

## 5. Presentation state

UI models contain only:
- connection state and safe error text;
- selected profile identifier and display summary;
- permission availability;
- coarse network kind and validated status;
- aggregate diagnostic values.

They never contain UUIDs, raw VLESS URIs, subscription credentials, encryption keys, or decrypted configuration blobs.

## 6. Lifecycle and concurrency rules

- Use a single application-scoped owner for VPN status; screens collect its StateFlow with lifecycle-aware collection.
- Serialize state-changing commands through one reducer/actor or Mutex-protected coordinator.
- Give each asynchronous operation an operation ID so stale completions cannot overwrite a newer state.
- Make stop/cleanup idempotent and safe when called more than once.
- Cancel collectors when their owning scope is cleared; Android network callbacks must always be unregistered by the adapter that registered them.
- Use WorkManager only for deferrable maintenance that remains valid after process death. It must not be used to keep a VPN session alive or perform background connection recovery.
- Persist profile data separately from ephemeral connection/UI state.

## 7. Safe failure contract

A failed or unavailable runtime must be represented explicitly. The application must not display CONNECTED unless the platform reports an established tunnel and the runtime is ready. Shutdown must release only resources actually acquired by this application, and failure to start must leave ordinary device networking untouched.

## 8. Implementation sequence

1. Add pure Kotlin state models and reducer tests.
2. Add lifecycle-aware presentation mapping and safe error codes.
3. Add a network observation adapter for diagnostics only, with callback unregistration tests.
4. Add diagnostics aggregation and redaction tests.
5. Add profile repository tests around the existing encrypted storage implementation.
6. Verify Gradle/CI and dependency/license inventory.

Out of scope: packet tunneling, proxy transports, DPI/filter evasion, automatic route switching or fallback, split tunneling, traffic interception, and automatic reconnection intended to bypass network restrictions.
