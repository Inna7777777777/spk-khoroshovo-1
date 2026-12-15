# Infrastructure

- `compose.postgres.yml` is the PostgreSQL 16 development/persistence service adapted from the donor deployment setup. It intentionally does not publish the database beyond loopback.
- `backup/postgres-backup.sh` creates a compressed logical backup using the database container's configured role. Store backups outside the repository and test restores regularly.
- The donor's plain HTTP Nginx configuration is not copied as HTTPS: it has no TLS termination. The Traefik compose in `spk-ultra` contains ACME/TLS ideas but also exposes unrelated admin services and is not a drop-in configuration for this monorepo. A production edge proxy will be added only after the web/API container topology and domain are fixed.
- The donor Python Dockerfiles and compose services are not compatible with this pnpm/TypeScript/Prisma workspace and are deliberately excluded.
