# PostgreSQL roles and deployment runbook

This runbook describes the shared PostgreSQL 16 database used by both API
deployments in this branch. It does not run or authorize a production deploy.

## 1. Role model

Use exactly two application roles:

| Role | Purpose | Ownership and privileges |
|---|---|---|
| `spk_migrator` | Schema owner and migration/seed identity | Owns schema `public`, application tables (including `_prisma_migrations`), sequences, ENUM types and user-defined functions/procedures. Runs Prisma DDL and the one-time seed. |
| `spk_runtime` | API runtime identity | Owns no schema or database objects. No DDL, role administration or membership in `spk_migrator`. Receives only application DML (SELECT/INSERT/UPDATE/DELETE), sequence USAGE/SELECT and ENUM USAGE. On `public.audit_logs`, it has strictly SELECT and INSERT. |

The scripts prompt for both role passwords without echoing them. Use a database
administrator account for role setup; do not use either application role to
create or alter roles.

## 2. Prepare the shared database

1. Provision PostgreSQL 16 and create the application database (for example,
   `spk_khoroshovo`). The database must be reachable from the VPS, the Yandex
   Serverless Containers VPC, and the dedicated GitHub Actions self-hosted
   runner used by the `migrate` job.
2. Require TLS for every connection. Use `sslmode=require`, `verify-ca` or
   `verify-full`; prefer certificate and hostname verification where the
   provider supports it.
3. Do not assign a public IP or expose PostgreSQL to the public internet.
   Permit access through the private VPC/network and narrowly scoped security
   groups/firewall rules for the three required clients.
4. Keep the migration and runtime credentials separate. The role names in the
   URLs must be `spk_migrator` and `spk_runtime`, respectively.

### Yandex Managed PostgreSQL connection endpoints

- `MIGRATOR_DATABASE_URL`: use the direct database endpoint on TCP port
  **5432**. A session-mode connection pooler is also acceptable if the provider
  supports it. Do not use transaction-mode pooling for Prisma Migrate: its
  advisory-lock and prepared-statement behavior requires a session-preserving
  connection.
- `RUNTIME_DATABASE_URL` (or the shared runtime secret
  `SHARED_DATABASE_URL`): use the runtime endpoint on TCP port **6432** when
  using the Yandex pooler. If connecting directly instead, use the direct
  endpoint and port 5432; port 6432 is the runtime pooler port, not the
  migration endpoint.
- Both URLs must use TLS, for example
  `?sslmode=require` (or stricter `verify-ca` / `verify-full`). Use the
  provider's actual CA/certificate requirements for stricter verification.

The workflow validates that the migration and runtime URLs target the same
host, port and database, enforce TLS, and use different usernames. Configure
the `database` GitHub Environment secret `MIGRATION_DATABASE_URL` with the
`spk_migrator` URL, and repository secret `SHARED_DATABASE_URL` with the
`spk_runtime` URL.

## 3. First initialization on an empty database

Run these steps in order. The first role setup must tolerate missing
`public.audit_logs` and `public._prisma_migrations`.

1. Create the empty PostgreSQL database.
2. From the repository root, run the role setup as a database administrator.
   The script prompts for passwords for both roles:

   ```sh
   psql "$ADMIN_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
     -v db_name=spk_khoroshovo -f deploy/sql/setup-roles.sql
   ```

   Replace `spk_khoroshovo` with the actual database name. The script creates
   `spk_migrator` and `spk_runtime`, grants the administrator membership in
   `spk_migrator` for managed-service ownership transfer, assigns ownership
   and configures runtime/default privileges.

3. Apply Prisma migrations as `spk_migrator` (the workflow's
   `MIGRATION_DATABASE_URL`):

   ```sh
   pnpm --filter @spk/db exec prisma migrate deploy --schema prisma/schema.prisma
   ```

   The production workflow runs this command once in its dedicated
   `migrate` job before either API deployment. Do not run migrations from an
   API container or at API startup.

4. Run `deploy/sql/setup-roles.sql` a second time as the database
   administrator. Prisma has now created `public._prisma_migrations`; the
   second pass removes all table privileges on it from `PUBLIC` and
   `spk_runtime`. It also reapplies the audit-log ACL if that table exists.

5. Verify the role configuration:

   ```sh
   psql "$RUNTIME_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
     -f deploy/sql/check-roles.sql
   ```

   The migration-ledger check must report no SELECT or INSERT access for
   `spk_runtime`. The audit-log check must report SELECT and INSERT as true,
   with UPDATE, DELETE and TRUNCATE false.

6. Perform the initial seed once as `spk_migrator`. The repository seed
   initializes the first ADMIN account as well as the baseline tariff, plot,
   channel and public-landing data. Supply the password only to this one
   command; do not save `SEED_ADMIN_PASSWORD` in the API's persistent
   environment, Compose `.env`, a container revision, or a GitHub repository
   variable:

   ```sh
   read -r -p "First administrator phone: " SEED_ADMIN_PHONE
   read -r -s -p "First administrator password: " SEED_ADMIN_PASSWORD
   printf '\\n'
   DATABASE_URL="$MIGRATOR_DATABASE_URL" \
     SEED_ADMIN_PHONE="$SEED_ADMIN_PHONE" \
     SEED_ADMIN_PASSWORD="$SEED_ADMIN_PASSWORD" \
     pnpm --filter @spk/db exec prisma db seed
   unset SEED_ADMIN_PHONE SEED_ADMIN_PASSWORD
   ```

   Use a strong password of at least 12 characters. The seed code creates the
   first ADMIN account if the phone is not already registered and ensures the
   ADMIN role is assigned. Keep the password in an approved password manager
   and rotate it through the application's supported account process after
   initial access.

## 4. Existing database migration to the role model

For a database that already contains application data:

1. Take and verify a recoverable backup before changing ownership or ACLs.
   Use `pg_dump` (custom format recommended) and/or a provider snapshot.
   Example:

   ```sh
   pg_dump --format=custom --no-owner --file=spk-before-role-cutover.dump \
     "$CURRENT_DATABASE_URL"
   ```

   Store the dump securely and verify that it can be listed/restored. A
   snapshot is an additional recovery option, not a substitute for checking
   the dump.

2. Run `deploy/sql/setup-roles.sql` as a database administrator:

   ```sh
   psql "$ADMIN_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
     -v db_name=spk_khoroshovo -f deploy/sql/setup-roles.sql
   ```

   This transfers ownership of existing public application objects to
   `spk_migrator`, establishes default privileges for future objects and
   restricts `public.audit_logs`. If the Prisma migration ledger exists,
   runtime access to it is revoked in the same pass.

3. Run `deploy/sql/check-roles.sql` and inspect all results before cutover.
   In particular, verify ownership, ENUM usage, audit-log privileges and the
   absence of inherited roles for `spk_runtime`.
4. Switch the API runtime connection to the URL authenticated as
   `spk_runtime`. Do not switch the API to `spk_migrator`. Confirm health
   and application behavior before retiring the previous connection.
5. If the schema is subsequently changed by Prisma migrations, run those
   migrations only as `spk_migrator`. Re-run the role setup after migrations
   if a new `_prisma_migrations` table was created or the migration process
   changed its ACL; then re-run the checks.

## 5. VPS and dual-cloud runtime wiring

Both production API instances must connect to the same external PostgreSQL 16
database, using the `spk_runtime` credential:

- The source secret is `SHARED_DATABASE_URL`. The current
  `.github/workflows/deploy-dual.yml` passes that secret to the VPS deployment
  as the Compose interpolation variable `DATABASE_URL`; the
  `api` service in `deploy/docker-compose.prod.yml` injects it into the
  container's `DATABASE_URL`. This is an intentional naming bridge in the
  current workflow/Compose configuration; the secret itself must contain the
  `spk_runtime` URL, never the migrator URL.
- The Yandex Serverless Container revision receives the same
  `SHARED_DATABASE_URL` secret as its runtime `DATABASE_URL`.
- The previous local PostgreSQL service and its `postgres_data` Docker volume
  remain in `deploy/docker-compose.prod.yml` under the opt-in Compose profile
  `legacy-db`. It is not the production API database and must not be wired
  back as `db:5432`. Keep it stopped during normal operation; use it only for
  controlled export, backup or rollback.

The legacy service can be started explicitly when needed:

```sh
docker compose --profile legacy-db -p spk-khoroshovo1 \
  --env-file .env -f deploy/docker-compose.prod.yml up -d postgres
```

Before the first shared-database cutover, export/restore the legacy data and
verify it in the shared database. The dual deployment workflow does not copy
database contents. Do not delete the legacy volume until the backup, restore
and application cutover have been verified and the retention period approved.

## 6. Verification checklist

Run the checks after role setup and again after cutover:

- [ ] `/health` responds successfully if the deployment's external routing
      exposes this alias. The current workflow's explicit API health probe is
      `/api/health` and expects `"database":"connected"`.
- [ ] `/ready` responds successfully.
- [ ] `/api/public/landing` returns the public landing payload.
- [ ] `deploy/sql/check-roles.sql` shows
      `spk_runtime` can SELECT and INSERT on `public.audit_logs`, but cannot
      UPDATE, DELETE or TRUNCATE it.
- [ ] `spk_runtime` has no column-level UPDATE/DELETE privileges on
      `public.audit_logs`; the setup script removes column ACLs for
      `PUBLIC` and `spk_runtime`.
- [ ] `spk_runtime` has no SELECT/INSERT (or other table) privileges on
      `public._prisma_migrations` once the table exists.
- [ ] `spk_runtime` owns no schema/application objects and has no inherited
      role membership.
- [ ] Both APIs use the same shared database and the runtime URL authenticates
      as `spk_runtime`; migrations use `spk_migrator`.

For an explicit negative permission test, connect as `spk_runtime` and
confirm that the following statements fail with a permission error (use a
disposable transaction and roll it back):

```sql
UPDATE public.audit_logs SET id = id WHERE false;
DELETE FROM public.audit_logs WHERE false;
TRUNCATE TABLE public.audit_logs;
SELECT * FROM public._prisma_migrations;
```

The final SELECT is expected to fail after the second setup pass. Do not run
the TRUNCATE test against production data; use a transaction and a controlled
test database, or rely on the privilege check from `check-roles.sql`.

## 7. Quick rollback table

| Symptom | Immediate action | Recovery path |
|---|---|---|
| New API cannot connect to shared PostgreSQL | Stop/revert the API release; do not grant DDL to `spk_runtime` | Check TLS, VPC/security-group rules, URL host/database and runtime password. Restore the previous API environment only if it points to a verified database. |
| Runtime permission error after cutover | Keep the previous API release available; do not promote `spk_migrator` to runtime | Inspect the failing object and required DML. Grant only the minimum required runtime privilege, then rerun `check-roles.sql`. |
| Migration fails | Do not start either new API revision and do not manually edit migration history | Preserve logs; fix the migration/database issue and rerun the controlled migration job as `spk_migrator`. Restore from the pre-change backup only under an approved recovery decision. |
| Shared database is unavailable or data is damaged | Stop writes from both API deployments to avoid divergent data | Recover the shared PostgreSQL service from provider snapshot or verified `pg_dump`; validate before reconnecting either API. |
| Need to return to the former VPS database | Stop the new API and preserve the shared database for investigation | Start `postgres` with Compose profile `legacy-db` only after confirming the legacy volume is intact and the rollback data-loss window is accepted. Pointing the API back to local `db:5432` is a deliberate emergency rollback, not the normal configuration. |

Never run schema migrations from the API container. Never remove the legacy
PostgreSQL volume or overwrite the shared database as an improvised rollback.
