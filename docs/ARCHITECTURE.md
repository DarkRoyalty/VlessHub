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

## VPN runtime candidate

The current candidate is upstream Xray-core with its documented Android TUN integration. Xray-core documents obtaining the TUN file descriptor from Android `VpnService` and passing it to Xray (`xray.tun.fd` / `XRAY_TUN_FD`), including Android library integration through `gomobile bind`. Its repository is licensed under MPL-2.0. Before shipping, pin an exact upstream revision, build reproducibly for supported Android ABIs, audit the full transitive dependency/license inventory, preserve required notices, and publish source for any covered modifications as required by MPL-2.0. This is a technical candidate, not yet an integrated or tested runtime.

## Decisions still requiring infrastructure work

- Hosting provider, regions, capacity and operating budget for managed endpoints.
- Control-plane hosting and account model.
- Final application ID before the first Play Console listing.
- Final VLESS runtime and its complete transitive license inventory.
- Operational support, abuse handling, incident response and data-retention policy.
