# Realtime fanout across API replicas

## Architecture

The API uses PostgreSQL LISTEN/NOTIFY as its shared, ephemeral invalidation bus. Each API process opens one dedicated PostgreSQL connection with application name `spk-api-realtime-listener` and listens on the fixed channel `spk_realtime_events`.

Successful authenticated mutations publish a compact JSON invalidation through `pg_notify`. PostgreSQL delivers the notification to every listening API process, and each process forwards it only to its own connected WebSocket clients. Browsers then re-fetch authoritative data through the REST API; no message body, attachment, cabinet data, or permission decision is sent through the notification channel.

Private conversation notifications carry only a collection key and a bounded list of participant user IDs. Every API replica filters its local WebSocket connections against that list. Session revocation uses a separate `close-user` event so logout closes sockets on every replica, not only the replica that handled the HTTP request.

## Scaling API replicas

The production Compose file supports `API_REPLICAS` (default `1`). Automated VPS releases read it from the GitHub Actions `vps` environment variable (default `1`) and pass it to Compose without changing the production `.env`; manual Compose runs can set it in `.env`. Caddy discovers API containers through Docker's embedded DNS and refreshes its dynamic A-record upstream list every five seconds, balancing new HTTP and WebSocket connections across available replicas. The deployment acceptance probe checks every running API container, not just the first one.

Increase `API_REPLICAS` only after reviewing CPU/RAM headroom and database connection capacity **and** moving request rate limiting to shared storage. The current bounded request limiter is process-local, so per-instance quotas would otherwise multiply across replicas. The current small VPS remains at the safe default of one replica; this change makes WebSocket fanout and proxy routing replica-aware but does not claim all API state is shared.

## Failure and recovery

- Listener connections reconnect with bounded exponential backoff.
- The API starts accepting traffic only after its PostgreSQL listener is ready.
- `/api/health`, `/ready`, and `/api/ready` report the realtime bus state; readiness is HTTP 503 while the listener is disconnected.
- If the bus drops after startup, local notifications still work, the API logs a bounded warning, and readiness turns unhealthy. REST polling remains a browser fallback.
- Reconnection does not replay old notifications. This is intentional: notifications are invalidations, not durable messages. Each API replica broadcasts a wildcard invalidation to its connected sockets when its listener reconnects, and clients reconcile current state from REST.
- Payloads are kept below PostgreSQL's 8 KB NOTIFY limit by splitting participant lists into bounded chunks.
- No database schema migration, trigger, Redis service, or additional secret is required.

## Production verification

The VPS deployment workflow verifies all three API health/readiness endpoints from inside the API container and checks that the public Caddy `/api/realtime` route reaches the API gateway. An unauthenticated WebSocket handshake must be rejected with HTTP 401; authenticated upgrade and participant-isolation behavior are exercised by the isolated PostgreSQL integration tests.

Useful read-only diagnostics for an operator with database access:

```sql
SELECT application_name, state, wait_event_type, wait_event
FROM pg_stat_activity
WHERE application_name = 'spk-api-realtime-listener';

SELECT pg_listening_channels();
```

Run the diagnostics in the same database session for `pg_listening_channels()`; the expected channel is `spk_realtime_events`. Do not expose connection strings or credentials in logs or support messages.
