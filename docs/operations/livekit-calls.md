# LiveKit calling service

The application uses **LiveKit** for member/public audio and video calls. MediaMTX is a separate camera-streaming service; Jitsi and coturn are not part of the current deployment.

## Required API runtime configuration

- `LIVEKIT_API_KEY`: LiveKit API key.
- `LIVEKIT_API_SECRET`: matching API secret; at least 32 UTF-8 bytes.
- `LIVEKIT_URL`: public WebSocket URL, e.g. `wss://<APP_DOMAIN>/livekit`.

Keep the API key and secret server-side only. Never put them in `VITE_*`, browser runtime config, source control, or public client settings.

For GitHub Actions deployment, add the following to the repository's **Environment → vps**:
- Secrets: `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`.
- Variable: `LIVEKIT_URL` (public endpoint; it is not a credential).

The deploy workflow transfers non-empty values through a short-lived, permission-restricted file, merges them atomically into `/opt/spk-khoroshovo-1/.env`, preserves existing VPS values when a GitHub value is blank, and validates the final config without printing values. The existing server-local `.env` remains the fallback until the Environment values are configured.

## Existing Docker Compose services and network

`deploy/docker-compose.prod.yml` already runs `livekit/livekit-server` as service `livekit`. It is reverse-proxied through Caddy at `/livekit/*`. The current server configuration uses:
- TCP 7881 for ICE/TCP fallback.
- UDP 50000–50100 for media relay.
- API/WebSocket signaling on internal TCP 7880 behind Caddy HTTPS/WSS.

The VPS firewall must allow inbound TCP 80/443, TCP 7881, and UDP 50000–50100. Confirm the provider security group and host firewall both permit these ports. Keep UDP media relay distinct from WSS signaling; opening 443 alone does not provide media connectivity. Caddy already publishes 443/TCP and 443/UDP for HTTPS/HTTP3; this does not replace the LiveKit media UDP range.

No separate Jitsi or coturn service is configured. Do not add Jitsi to the current small VPS. If restrictive NATs require TURN relay, design and size a separate coturn/TLS deployment with its own public DNS, certificate, credentials and firewall rules; do not assume `TURN_SECRET` alone enables it.

## Activation checks

1. Confirm the three variables exist in the protected VPS `.env` (never print their values).
2. Run `docker compose -p spk-khoroshovo1 --env-file /opt/spk-khoroshovo-1/.env -f /opt/spk-khoroshovo-1/deploy/docker-compose.prod.yml config -q`.
3. Confirm the LiveKit container is running and Caddy routes WSS to it.
4. Join a test room from two independent clients on different networks (one Wi-Fi, one mobile network); test audio, video, microphone/camera permissions, reconnect after network loss and ICE candidate selection. An API token response or successful WSS handshake alone does not prove media connectivity.
