# PostgreSQL 16 roles and dual-cloud deployment runbook

This runbook records the role, database and deployment rules for the current
PR #22 branch. It is intentionally aligned with the checked-in role scripts,
Compose file, API image and Caddy routing. It does not perform a deployment.

## 1. PostgreSQL role model

Use only these two application login roles:

| Role | Purpose | Required ownership and privileges |
|---|---|---|
| `spk_migrator` | Schema migration and one-time seed identity | Owns schema `public`, application tables, `public._prisma_migrations`, sequences, user-defined ENUM types and user-defined functions/procedures. Performs DDL through `prisma migrate deploy` and runs the one-time `prisma db seed`. |
| `spk_runtime` | API runtime identity for both VPS and Yandex Serverless Containers | Owns no schema or application objects; has no DDL privileges and is not a member of `spk_migrator`. Uses `SHARED_DATABASE_URL`. Has no access to `public._prisma_migrations`. On `public.audit_logs`, has exactly SELECT and INSERT; UPDATE, DELETE and TRUNCATE are denied by ACLs and append-only triggers. |

The only migration credential is `MIGRATION_DATABASE_URL`, stored as a secret
in GitHub Environment `database` and consumed by the dedicated self-hosted
runner with labels `self-hosted`, `linux`, `x64`, `spk-db-network`.
The runtime credential is the repository secret `SHARED_DATABASE_URL`, used
by both API deployments. Never give `MIGRATION_DATABASE_URL` to an API
container or Serverless Container revision.

### Password policy and setup script

`deploy/sql/setup-roles.sql` prompts interactively using psql `\\prompt -s`.
Use two different, randomly generated passwords, each at least 20 characters.
They are not supplied as command-line arguments and must never be committed
to Git, copied into deployment manifests, or written into logs. The script
validates the minimum length and difference before making changes.

The setup script runs its role/ownership/ACL statements in one transaction.
With `ON_ERROR_STOP`, a failed or interrupted run rolls back that transaction.
Fix the cause and rerun the complete script as the database administrator;
do not try to continue from the middle or grant migration privileges to
`spk_runtime`.

## 2. Network and shared PostgreSQL prerequisites

Provision one PostgreSQL 16 database for both API deployments.

- Require TLS on every connection: `sslmode=require`, `verify-ca` or
  `verify-full`. Prefer certificate and hostname verification when the
  provider supports it.
- For Yandex Managed PostgreSQL, keep the cluster without a public IP.
  Permit connections through the private VPC and narrowly scoped security
  groups/network rules only.
- Enable automatic backups and deletion protection before production data is
  stored. Confirm backup retention and perform a restore test.
- The database must be reachable from the VPS, the Yandex Serverless
  Containers VPC, and the dedicated GitHub Actions migration runner. Do not
  expose PostgreSQL to the public internet or use GitHub-hosted runner IP
  ranges as a substitute for a private runner.
- Keep runtime and migration credentials separate. Both URLs must identify
  the same logical cluster and database, but authenticate as different roles.

### Yandex Managed PostgreSQL ports

- `MIGRATION_DATABASE_URL` and administrative DDL connections: use the
  direct PostgreSQL endpoint on TCP **5432**, or a session-mode pooler that
  preserves the session. Do not use transaction-mode pooling for Prisma
  Migrate because advisory locks and prepared statements require a
  session-preserving connection.
- `SHARED_DATABASE_URL` for `spk_runtime`: transaction-pooling port
  **6432** may be used for API runtime connections, subject to the cluster's
  connection limits and application pool sizing. Keep the runtime connection
  pool small enough for the Managed PostgreSQL connection budget.
- Do not put port 6432 in `MIGRATION_DATABASE_URL`.

**Current workflow compatibility caveat:** the unchanged
`.github/workflows/deploy-dual.yml` currently validates that migration and
runtime URLs have the same host, port and database. Therefore a 5432
migration URL and a 6432 runtime URL will fail that validation even when
they reach the same Managed PostgreSQL cluster. This PR deliberately does
not modify the workflow. Until its validation is changed in a separately
approved task to compare cluster/database identity while allowing the
documented endpoint split, use a session-preserving/direct endpoint on the
same port for both URLs or do not enable this Yandex pooler configuration.
Do not bypass or weaken the workflow validation manually.

## 3. First initialization on a clean database

Perform these steps in order:

1. Create the PostgreSQL 16 database if it does not already exist.
2. Run the first role setup as a database administrator:

   ```sh
   psql "$ADMIN_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
     -v db_name=spk_khoroshovo -f deploy/sql/setup-roles.sql
   ```

   Replace `spk_khoroshovo` with the actual database name. Enter the two
   different role passwords at the hidden prompts. The first pass tolerates
   the absence of `public.audit_logs` and `public._prisma_migrations`.

3. Apply Prisma migrations as `spk_migrator`, using only
   `MIGRATION_DATABASE_URL`:

   ```sh
   DATABASE_URL="$MIGRATION_DATABASE_URL" \
     pnpm --filter @spk/db exec prisma migrate deploy --schema prisma/schema.prisma
   ```

   In GitHub Actions, the `migrate` job obtains this URL from Environment
   `database` and runs on the dedicated private-network self-hosted runner.
   Never run migrations from either API container or during API startup.

4. Run `deploy/sql/setup-roles.sql` a second time as the database
   administrator. This pass transfers/aligns ownership again and revokes
   `PUBLIC` and `spk_runtime` privileges on the now-created
   `public._prisma_migrations`. It also reapplies the restricted audit-log
   ACL.

5. Verify the result:

   ```sh
   psql "$RUNTIME_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
     -f deploy/sql/check-roles.sql
   ```

   `RUNTIME_DATABASE_URL` here must authenticate as `spk_runtime`; the
   read-only check script can also be run by an administrator. Confirm:
   audit-log SELECT/INSERT are true and UPDATE/DELETE/TRUNCATE are false;
   the append-only triggers are present and enabled; migration-ledger SELECT
   and INSERT are false; and no role is inherited by `spk_runtime`.

6. Run the seed exactly once as `spk_migrator`. The repository seed creates
   the baseline tariffs, unverified plot placeholders, chat channels and
   public landing sections, and creates/assigns the first ADMIN role when
   both seed variables are supplied. The administrator password must be at
   least 12 characters:

   ```sh
   read -r -p "First administrator phone: " SEED_ADMIN_PHONE
   read -r -s -p "First administrator password: " SEED_ADMIN_PASSWORD
   printf '\\n'
   DATABASE_URL="$MIGRATION_DATABASE_URL" \
     SEED_ADMIN_PHONE="$SEED_ADMIN_PHONE" \
     SEED_ADMIN_PASSWORD="$SEED_ADMIN_PASSWORD" \
     pnpm --filter @spk/db exec prisma db seed
   unset SEED_ADMIN_PHONE SEED_ADMIN_PASSWORD
   ```

   Do not store `SEED_ADMIN_PASSWORD` in the API's persistent environment,
   Compose `.env`, Serverless Container revision, GitHub repository secret,
   or runtime configuration. Keep the initial password in an approved
   password manager and rotate it after first access.

   **Important current-workflow caveat:** the unchanged Yandex deploy job
   conditionally adds `SEED_ADMIN_PHONE` and `SEED_ADMIN_PASSWORD` to the
   Serverless Container revision when the corresponding Yandex Environment
   variable/secret is populated. To meet the no-persistent-seed-secret rule,
   do not configure those two Yandex values; if they were previously
   configured, remove them from the Yandex Environment and remove the
   variables from the existing revision. The workflow file is intentionally
   outside the scope of this PR, so this behavior must be corrected in a
   separately approved workflow change before anyone relies on automated
   revision deployment with seed credentials configured.

## 4. Cutover of an existing database

Before changing ownership or switching either API:

1. Take a recoverable backup of the existing database using a custom-format
   dump and/or a Managed PostgreSQL snapshot. Verify that the dump can be
   listed and that restore instructions are available:

   ```sh
   pg_dump --format=custom --file=spk-before-role-cutover.dump \
     "$CURRENT_DATABASE_URL"
   pg_restore --list spk-before-role-cutover.dump >/dev/null
   ```

2. If the current data is in the former VPS PostgreSQL volume, start the
   `postgres` service only with the Compose profile `legacy-db`, export its
   data, restore it into the shared PostgreSQL 16 database, and reconcile
   row counts/critical records before cutover. The deployment workflow does
   not copy data from the legacy volume.
3. Run `deploy/sql/setup-roles.sql` as the database administrator:

   ```sh
   psql "$ADMIN_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
     -v db_name=spk_khoroshovo -f deploy/sql/setup-roles.sql
   ```

4. Run `deploy/sql/check-roles.sql`; verify owners, audit-log ACLs/triggers,
   migration-ledger denial and absence of inherited privileges.
5. Switch both APIs to `SHARED_DATABASE_URL` authenticated as
   `spk_runtime`. Keep the previous deployment and verified backup available
   until health, login, writes and audit behavior have been accepted.

## 5. VPS Compose, Caddy and LiveKit

- The VPS API image is built from the single `deploy/api.Dockerfile`.
  Node runs as PID 1. The image/Compose startup does not run Prisma
  migrations; the workflow's single `migrate` job is the only automated
  production migration step.
- The API service in `deploy/docker-compose.prod.yml` receives
  `DATABASE_URL` from the deployment environment. The workflow maps the
  repository secret `SHARED_DATABASE_URL` into that Compose variable.
  The secret must contain the URL for `spk_runtime`, not
  `spk_migrator`. Both VPS and Yandex API instances use the same shared
  database and runtime role.
- The former local PostgreSQL service and its `postgres_data` Docker volume
  remain under the opt-in Compose profile `legacy-db`. It is for export,
  backup and controlled rollback only. It is not the normal API database;
  do not configure production API to use local `db:5432`.
- To start the retained database for a controlled export:

  ```sh
  docker compose --profile legacy-db -p spk-khoroshovo1 \
    --env-file .env -f deploy/docker-compose.prod.yml up -d postgres
  ```

- Preserve the existing `deploy/Caddyfile` routing: `/health` and
  `/ready` proxy to the API; `/api/*` proxies to the API;
  `handle_path /livekit/*` proxies to the VPS LiveKit service; remaining
  paths serve the SPA. Do not replace the Caddyfile with a config that drops
  the LiveKit handler.
- Yandex API uses the VPS LiveKit endpoint
  `wss://153-51-190-90.sslip.io/livekit`. The VPS firewall/security group
  must allow TCP **7881** and UDP **50000-50100** for LiveKit media.
- Set `APP_ORIGIN` and `CORS_ALLOWED_ORIGINS` to the exact HTTPS origin for
  each deployment (VPS and Yandex separately). Do not use `*` with
  credentialed CORS. Authentication cookies must remain `HttpOnly`,
  `Secure` and `SameSite=Lax`; test the actual browser cookie behavior on
  both domains.

Never add passwords, JWT secrets, private keys, database URLs or integration
tokens to `VITE_*` variables, frontend build arguments or
`runtime-config.json`. The frontend may receive public URLs/configuration
only.

## 6. Acceptance checklist

Run these checks independently against the VPS origin and the Yandex API
Gateway origin:

- [ ] `GET /health` returns HTTP 200.
- [ ] `GET /ready` returns HTTP 200.
- [ ] `GET /api/public/landing` returns valid JSON.
- [ ] An ADMIN can sign in; the browser receives and sends the protected
      `HttpOnly; Secure; SameSite=Lax` cookie.
- [ ] CORS preflight `OPTIONS` succeeds for the exact configured origin, and
      authenticated `PATCH` requests work through the proxy.
- [ ] Server-side authorization rejects attempts by `CHAIRMAN` and
      `BOARD` to modify `spentRub`; `spentRub: null` remains JSON null and
      is not coerced to zero or an empty string.
- [ ] `deploy/sql/check-roles.sql` reports `spk_runtime` SELECT/INSERT on
      `public.audit_logs`, and no UPDATE/DELETE/TRUNCATE privileges.
- [ ] The enabled migration-created triggers
      `trg_audit_logs_immutable` (UPDATE/DELETE) and
      `trg_audit_logs_immutable_truncate` (TRUNCATE) are present. Their
      function `prevent_audit_logs_mutation()` raises an exception for
      mutation attempts. ACL denial is the primary runtime control; triggers
      are defense in depth.
- [ ] `spk_runtime` has no access to `public._prisma_migrations`, owns no
      application objects and inherits no role.
- [ ] Logs redact `cookie`, `authorization`, passwords, tokens and phone
      numbers. Check application, reverse-proxy and deployment logs.
- [ ] Production pages do not show demo-mode banners. Empty states are
      designed states, not raw placeholder/debug text.
- [ ] Interactive buttons have a minimum target size of 44×44 px.
- [ ] Monetary values and bank requisites use tabular numerals
      (`tabular-nums`); the requisites copy button copies the expected value.

For controlled negative audit tests, use a disposable database or a safe
transaction and verify UPDATE, DELETE and TRUNCATE are rejected. Do not test
TRUNCATE against production data. Verify migration-ledger access as
`spk_runtime` is denied after the second role-setup pass.

## 7. Quick rollback and incident actions

| Incident | Immediate action | Recovery |
|---|---|---|
| `setup-roles.sql` stops or connection drops midway | Do not switch APIs or continue from the failed statement. The script's transaction should roll back. | Preserve the error output, fix the cause, reconnect as DB administrator and rerun the entire script with `ON_ERROR_STOP=1`. Re-run `check-roles.sql` before cutover. If transaction rollback cannot be confirmed, inspect role memberships, ownership and ACLs before retrying. |
| API was accidentally started with `MIGRATION_DATABASE_URL` | Immediately replace it with the `spk_runtime` URL from `SHARED_DATABASE_URL`; stop/restart the affected API and verify its effective connection identity. | Rotate the `spk_migrator` password, update only the GitHub Environment `database` secret, inspect logs for DDL or migration activity, and rerun role/permission checks. Do not leave the migration URL in any API revision. |
| Suspected audit-log bypass or missing/disabled trigger | Stop the affected write path and preserve database/application logs and a forensic snapshot. | Verify ACLs and both migration-created triggers. Restore the schema/trigger definitions from the approved migration/backup path; reconcile audit records from trusted backups. Do not silently rewrite or delete audit history. |
| Failed schema migration or incompatible release | Do not start or continue deploying either new API revision. Preserve migration and deployment logs. | Restore the database from the verified pre-change backup/snapshot under an approved recovery decision, then deploy the matching compatible application revision. Do not manually edit `_prisma_migrations`. |
| Shared database unavailable or data damaged | Stop writes from both API deployments to avoid divergent datasets. | Recover the shared PostgreSQL service from provider snapshot or verified custom dump; validate data and permissions before reconnecting either API. |
| Return to former VPS database | Stop the new API and preserve the shared database for investigation. | Start the retained `postgres` service with profile `legacy-db` only after confirming the volume is intact and accepting the data-loss window. Repointing an API to that local database is an emergency rollback, not the normal topology. |

Do not delete the `legacy-db` volume until backup, restore, data comparison
and shared-database cutover have all been accepted. Do not promote
`spk_migrator` to runtime as a workaround for a permission error.
