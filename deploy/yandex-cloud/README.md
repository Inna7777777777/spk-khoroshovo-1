# Dual deployment: VPS + Yandex Cloud

Production is deployed by the single workflow `.github/workflows/deploy-dual.yml`.
It runs both CI workflows as reusable jobs, applies Prisma migrations once to the
shared PostgreSQL database, then deploys VPS and Yandex Cloud in parallel.

## Required architecture

- Both API instances use the same repository secret `SHARED_DATABASE_URL`.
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
   Serverless Containers VPC, and the GitHub Actions runner that executes the
   `migrate` job. Configure routing/NAT/firewall and TLS as required. GitHub-hosted
   runner egress IPs are not fixed; if the database is private, use a self-hosted
   runner in the database network or a secured tunnel instead of opening the DB
   broadly to the internet.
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

Create GitHub Environments named `vps` and `yandex`. Configure the secrets and
variables listed in the deployment instructions in the PR description. Common
database/JWT/LiveKit secrets are repository-level secrets so all three jobs
(migrate, VPS and Yandex) use exactly the same values.

Never place credentials in `VITE_*` variables. The web build only receives
`VITE_BASE_PATH=/`, `VITE_USE_API=true`, `VITE_DATA_SOURCE=api`, and
`VITE_API_URL=/api`.

## Database migration policy

Only the `migrate` job runs:

```sh
pnpm --filter @spk/db exec prisma migrate deploy --schema prisma/schema.prisma
```

Neither the VPS API container nor the Yandex Serverless Container runs migrations
at startup. The former local VPS database is retained as a stopped, opt-in
`legacy-db` service until its data has been backed up and migrated.
