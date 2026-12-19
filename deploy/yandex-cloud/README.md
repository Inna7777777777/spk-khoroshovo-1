# Dual deployment: VPS + Yandex Cloud

Production is deployed by the single workflow `.github/workflows/deploy-dual.yml`.
It runs both CI workflows as reusable jobs, applies Prisma migrations once to the
shared PostgreSQL database, then deploys VPS and Yandex Cloud in parallel.

## Required architecture

- Both API instances use the same repository secret `SHARED_DATABASE_URL`, with a restricted runtime database role.
- The one-time `migrate` job uses the separate Environment secret `MIGRATION_DATABASE_URL`, with a dedicated schema-migration role.
- Both API instances use the same repository secret `SHARED_JWT_SECRET`.
- The VPS API runs through Docker Compose + Caddy at
  `https://153-51-190-90.sslip.io`.
- Yandex serves the built `@spk/web` files from Object Storage. An existing API
  Gateway routes `/api/*` to the Serverless Container and all other GET paths to
  Object Storage (with `index.html` as the SPA fallback).
- LiveKit is deliberately not deployed to Serverless Containers. Yandex API
  instances issue tokens for the separate VPS LiveKit endpoint
  `wss://153-51-190-90.sslip.io/livekit`; WebRTC media uses the VPS UDP ports.

## One-time cloud prerequisites

1. Provision a PostgreSQL 16 database reachable from the VPS, the Yandex
   Serverless Containers VPC, and a dedicated self-hosted GitHub Actions runner
   in the database network. Configure routing/NAT/firewall and TLS as required.
   The `migrate` job is pinned to runner labels
   `[self-hosted, linux, x64, spk-db-network]`; register a runner with all four
   labels and outbound access to GitHub plus TCP access to PostgreSQL. Install Git
   2.29.0 or newer (SHA-256 object-format support). Do not expose PostgreSQL to
   GitHub-hosted runner address ranges or the public internet.
   Restrict this runner to this trusted repository, do not attach it to
   pull_request workflows or untrusted repositories, and prefer an ephemeral
   runner that is destroyed/recreated after each job.
   The repository previously ran a local PostgreSQL container on the VPS; its
   Docker volume is retained under the optional `legacy-db` Compose profile.
   Export/restore that data into the selected shared database before first
   production cutover. The workflow does not copy database contents.
2. Create a Yandex Container Registry and Serverless Container.
3. Create an Object Storage bucket. It can remain private: the API Gateway
   service account must have read access.
4. Create an API Gateway and attach the HTTPS custom domain/certificate (or use
   its default HTTPS hostname). Its service account must be allowed to invoke
   the Serverless Container and read Object Storage objects.
5. Configure the Serverless Container VPC network with a route/NAT path to the
   shared PostgreSQL host. If the database is on the VPS, allow the Yandex
   egress path at the VPS firewall; do not expose PostgreSQL to the whole
   internet.
6. Run LiveKit on the VPS with TCP 7881 and UDP 50000-50100 reachable. Caddy
   must keep `handle_path /livekit/*` and proxy `/api/*` to the VPS API.

The workflow updates an existing Serverless Container and API Gateway; it does
not create cloud resources, DNS records, certificates, PostgreSQL, VPC routes,
or firewall rules.

## GitHub configuration

Create GitHub Environments named `database`, `vps` and `yandex`.
Configure `MIGRATION_DATABASE_URL` as an Environment secret in `database`.
Configure the VPS and Yandex secrets/variables listed in the deployment
instructions in the PR description. Repository secrets `SHARED_DATABASE_URL`,
`SHARED_JWT_SECRET`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` are used by
the API deployments; the migration job does not receive JWT or LiveKit secrets.

Both URLs must enforce TLS (`sslmode=require`, `verify-ca` or `verify-full`).
The migration URL must target the same PostgreSQL host, port and database as
`SHARED_DATABASE_URL`, but authenticate as a different dedicated role. The
migration role must own the Prisma schema and the objects that checked-in
migrations may alter, and have the required database/schema CREATE privileges.
The runtime role must not own the schema or have DDL privileges; grant it only
the application DML privileges and sequence usage it needs. After restoring
the legacy dump, reconcile object ownership and grants before enabling either
API. The workflow validates TLS, target host/port/database and distinct
usernames before running Prisma.

Never place credentials in `VITE_*` variables. The web build only receives
`VITE_BASE_PATH=/`, `VITE_USE_API=true`, `VITE_DATA_SOURCE=api`, and
`VITE_API_URL=/api`.

## Database migration policy

Only the `migrate` job runs, on the private-network self-hosted runner and
using `MIGRATION_DATABASE_URL`:

```sh
pnpm --filter @spk/db exec prisma migrate deploy --schema prisma/schema.prisma
```

Neither the VPS API container nor the Yandex Serverless Container runs migrations
at startup. The former local VPS database is retained as a stopped, opt-in
`legacy-db` service until its data has been backed up and migrated.
