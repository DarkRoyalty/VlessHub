# VlessHub

VlessHub is an Android-first VLESS client with two profile sources:

1. VlessHub-operated VPN endpoints.
2. User-imported VLESS profiles.

The application must never report an active VPN connection unless the native VPN engine confirms that the tunnel is established.

## Current implementation

- Expo / React Native application shell.
- Local VLESS URI validation and profile preview.
- Android local Expo module registers the protected `VpnService` and exposes the system consent/status bridge.
- The service intentionally does not create a TUN interface until the VLESS packet engine is integrated.
- No VPN tunnel is created yet.
- No server catalog, account service, billing, or remote telemetry is connected yet.

## Development principles

- Keep the VPN engine isolated behind a native bridge.
- Keep profile parsing and validation independent from connection state.
- Treat VLESS links and UUIDs as credentials: do not log them or send them to analytics.
- Do not silently route user traffic or collect traffic contents.
- Keep monetization separate from tunnel establishment and never make security depend on ad tracking.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the initial architecture and staged implementation plan.
