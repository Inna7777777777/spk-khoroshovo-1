# Production deployment (Russian VPS)

The production Compose stack runs the Vite web build, Fastify API, PostgreSQL 16,
LiveKit and Caddy on one public domain. Caddy terminates HTTPS and routes
`/api/*` to the API and `/livekit/*` (WebSocket signaling) to LiveKit.
The browser uses same-origin API requests; the API returns the LiveKit URL
`wss://<APP_DOMAIN>/livekit`.

## Requirements

- Linux VPS with Docker Engine and the Docker Compose v2 plugin.
- A domain with A/AAAA records pointing to the VPS.
- TCP ports 80, 443 and 7881 open; UDP ports 50000–50100 open for LiveKit media.
- A strong unique PostgreSQL password, authentication/JWT secret and LiveKit key pair.

## Configure and start

From the repository root:

1. Create the deployment environment file:

   ```sh
   cp .env.example .env
   ```

2. Set at least these values in `.env` (use real secrets; do not commit this file):

   ```dotenv
   APP_DOMAIN=portal.example.ru
   ACME_EMAIL=admin@example.ru
   POSTGRES_DB=spk
   POSTGRES_USER=spk
   POSTGRES_PASSWORD=replace-with-a-long-random-alphanumeric-password
   AUTH_JWT_SECRET=replace-with-at-least-32-random-bytes
   JWT_SECRET=replace-with-at-least-32-random-bytes
   AUTH_COOKIE_SECURE=true
   LIVEKIT_API_KEY=replace-with-a-unique-key
   LIVEKIT_API_SECRET=replace-with-at-least-32-random-bytes
   ```

   Keep `POSTGRES_PASSWORD` URL-safe (letters and digits) because Compose
   constructs `DATABASE_URL` from it. Also populate the remaining required
   application settings from `.env.example` (for example the cooperative
   coordinates and any integrations you actually enable).

3. Validate and launch:

   ```sh
   docker compose --env-file .env -f deploy/docker-compose.prod.yml config
   docker compose --env-file .env -f deploy/docker-compose.prod.yml up -d --build
   ```

   The API container applies checked-in Prisma migrations before starting.
   PostgreSQL data and Caddy certificates are stored in named Docker volumes.

4. Check service health and logs:

   ```sh
   docker compose --env-file .env -f deploy/docker-compose.prod.yml ps
   docker compose --env-file .env -f deploy/docker-compose.prod.yml logs -f caddy api livekit
   curl -fsS https://$APP_DOMAIN/health
   ```

## Operations

- Update: `git pull --ff-only && docker compose --env-file .env -f deploy/docker-compose.prod.yml up -d --build`.
- Stop without deleting data: `docker compose --env-file .env -f deploy/docker-compose.prod.yml down`.
- Back up PostgreSQL before upgrades or migration changes:

  ```sh
  docker compose --env-file .env -f deploy/docker-compose.prod.yml exec -T postgres \
    pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" > spk-backup.sql
  ```

- Do not run `docker compose down -v` unless intentionally deleting database
  and certificate volumes. Restrict access to `.env` and backups.

The static jury demo on the public page is presentation-only. It does not create
a login session or replace API-side authentication and role authorization.
