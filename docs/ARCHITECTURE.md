# VlessHub architecture

## Product model

VlessHub supports two independent profile sources:

- **Managed endpoints:** servers operated by VlessHub and delivered through a control-plane API.
- **Imported profiles:** VLESS share links entered by the user and stored locally on the device.

Both sources must produce the same internal `VlessProfile` model. A profile's source is metadata; it must not change the tunnel's security guarantees.

## Android application layers

1. **Presentation** — screens, navigation, connection status, profile management.
2. **Domain** — profile model, URI parsing, validation, connection state machine.
3. **Storage** — encrypted local storage for UUIDs and imported configuration secrets.
4. **VPN bridge** — narrow TypeScript-to-Kotlin interface for start, stop, state, and statistics.
5. **Native VPN runtime** — Android `VpnService`, foreground-service lifecycle, tunnel routing, and the selected VLESS runtime.
6. **Control plane** — managed server catalog, account entitlements, subscription state, health metadata, and configuration delivery.

## Connection state machine

`idle -> permission_required -> starting -> connected -> stopping -> idle`

Any failed transition must end in an explicit `error` state with a safe, user-readable reason. The UI must derive its status from native runtime events, never from a timer or a local boolean.

## Security requirements

- Never log raw VLESS URIs, UUIDs, access tokens, or subscription credentials.
- Imported profiles are parsed locally. Do not upload them to VlessHub services.
- Encrypt sensitive profile material at rest using Android-backed secure storage.
- Encrypt traffic from the device to the VPN endpoint.
- Make the VPN disclosure and consent flow visible before the first VPN permission request.
- Do not inject, redirect, or manipulate third-party advertising traffic.
- Do not claim that a profile is reachable until a real connectivity check has completed.
- Validate server-provided catalog data and use authenticated transport for the control plane.

## Managed server control plane

The control plane is not the VPN data plane. It should provide only the metadata required by the app:

- server identifier, region, display name, supported protocol capabilities;
- availability/maintenance state and a health-check timestamp;
- account entitlement and subscription status;
- versioned configuration delivery.

It must not receive imported personal VLESS links. The actual VPN traffic must flow directly between the device and the selected VPN endpoint.

## Monetization boundaries

Premium entitlement can unlock product features or access to managed endpoints, but billing state must never be treated as proof that a tunnel is connected. Subscription validation belongs on the control plane and must be designed around the store's billing rules. No billing SDK is integrated in this initial stage.

## Delivery stages

1. **Foundation:** honest connection state, profile parser, app identity and dependency baseline.
2. **Local profiles:** encrypted persistence, import from clipboard/QR/file, edit/delete and safe export.
3. **Native Android runtime:** VpnService lifecycle, user consent, foreground notification, runtime bridge and real state reporting.
4. **VLESS engine:** integrate a selected runtime after license, ABI, maintenance, and Play distribution review.
5. **Managed service:** server catalog, account API, endpoint provisioning, health checks and entitlement service.
6. **Commercial release:** Play Billing, privacy disclosures, data safety declarations, policy review, staged rollout and operational monitoring.

## Android native foundation status

The local Expo module lives in `modules/vlesshub-vpn`. It registers `VlessHubVpnService` with `BIND_VPN_SERVICE`, exposes the system VPN-consent flow, and reports an explicit `engine_not_ready` state. The service currently stops immediately if invoked; it does not create a TUN interface, capture traffic, or claim a connection. This is intentional until the VLESS engine can safely process packets. Build with `npx expo prebuild --clean` followed by an Android native build; the module has not yet been compiled or device-tested in this repository workflow.

## VPN runtime candidate and integration constraints

The selected integration target for the first reproducible build is upstream **Xray-core v26.12.22**, pinned to release commit `cb0b20e` (tag `v26.12.22`). The upstream `go.mod` declares **Go 1.27**. Do not follow the moving `main` branch in release builds.

The upstream Android TUN implementation accepts the file descriptor created by Android `VpnService` through `xray.tun.fd` / `XRAY_TUN_FD`. The upstream TUN documentation also describes binding Xray's outbound sockets to the physical network interface through `autoOutboundsInterface`; Android needs the interface name. This must be part of the runtime design so Xray's own connections do not loop back into the VPN TUN. If the interface cannot be identified or bound, startup must fail closed instead of silently routing those sockets through the TUN.

The expected native boundary is a small Go wrapper exposed to Kotlin through `gomobile bind -target=android`. The Android service owns the `VpnService` lifecycle and TUN descriptor; the wrapper owns Xray instance startup, stop, and error propagation. Do not report `connected` until the engine has started successfully and the TUN is established. On any partial-start failure, close the Xray instance and the TUN descriptor before returning to `idle` or `error`.

Xray-core is licensed under MPL-2.0. Before distributing an APK, audit the full transitive dependency/license inventory, preserve upstream notices, provide the corresponding source for covered executable components and any covered modifications as required by MPL-2.0, and verify supported Android ABIs and current Android native-library alignment requirements.

**Status:** the upstream version and Android integration contract have been verified, but no Xray code or binary has been added to this repository. The current Android service still does not create a TUN interface or start an engine.

## Decisions still requiring infrastructure work

- Hosting provider, regions, capacity and operating budget for managed endpoints.
- Control-plane hosting and account model.
- Final application ID before the first Play Console listing.
- Final VLESS runtime and its complete transitive license inventory.
- Operational support, abuse handling, incident response and data-retention policy.
