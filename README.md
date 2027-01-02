# VlessHub

VlessHub is an Android-first VLESS client for user-imported profiles, with a planned catalog of VlessHub-operated endpoints.

## Current implementation

- Expo / React Native application shell.
- Local VLESS URI parsing, validation, profile preview, and encrypted local profile storage.
- Android `VpnService` lifecycle with system VPN consent handling.
- Xray Core is built as an Android AAR for arm64 and x86_64.
- The native service establishes an Android TUN interface and starts Xray with the TUN descriptor.
- Xray outbound sockets are passed through Android `VpnService.protect()` using the registered dialer controller.
- Connection status includes tunnel state and an optional public-IP check before and after connection.
- Debug APK and Xray AAR are built by GitHub Actions.

## Supported profile transports

The profile parser and Xray configuration builder currently support:
- TCP / RAW
- WebSocket (WS)
- gRPC
- HTTP Upgrade
- XHTTP / SplitHTTP

Security modes:
- None
- TLS
- Reality (requires public key and short ID)

Other transports are rejected during profile parsing rather than being accepted and failing later during connection setup.

## Build

Open the [Android build workflow](https://github.com/DarkRoyalty/VlessHub/actions/workflows/android-build.yml). Successful runs publish:
- `vlesshub-debug-apk`
- `vlesshub-xray-android-aar`

Artifacts are temporary GitHub Actions downloads and expire according to the workflow retention setting.

## Development principles

- Keep the VPN engine isolated behind the native bridge.
- Keep profile parsing and validation independent from connection state.
- Treat VLESS links and UUIDs as credentials: do not log them or send them to analytics.
- Do not silently route user traffic or collect traffic contents.
- Never report a connected state solely because the Android TUN interface exists; the native engine must also report ready.
- Physical-device tests are required to verify real traffic routing, socket protection, DNS behavior, and reconnect behavior.
- Keep monetization separate from tunnel establishment and never make security depend on ad tracking.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the architecture and staged implementation plan.
