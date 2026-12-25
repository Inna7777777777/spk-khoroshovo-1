# VPS API + web release

Requested release scope: update only the `api` and `web` Docker Compose services on the VPS.

- Production PostgreSQL migrations: not authorized; workflow keeps them disabled.
- PostgreSQL, Caddy, LiveKit and MediaMTX: must not be restarted or recreated.
- Yandex Cloud deployment: not requested.
- Verify API health, readiness, public landing data and authenticated WebSocket boundary after deployment.
