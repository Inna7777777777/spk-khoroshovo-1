# Production PostgreSQL automation

The production database workflow is deliberately separate from application deployment. It never deploys containers, changes application settings, deletes records, or merges a pull request.

## What the workflow does

File: `.github/workflows/production-db-ops.yml`

- Nightly at 02:17 UTC: runs a read-only preflight, creates a PostgreSQL custom-format dump, encrypts it with age, uploads the encrypted dump and SHA-256 sidecar to S3-compatible storage, checks the remote object size, decrypts it, restores it into a disposable isolated PostgreSQL 16 container, compares row counts for every user table, and tests UPDATE/DELETE/TRUNCATE audit guards on the restored copy.
- Backup rotation deletes only complete encrypted backup pairs whose object age is at least `BACKUP_RETENTION_DAYS` (default 90; minimum 30). The private bucket should also have provider-side versioning/lifecycle protection.
- Manual `audit`: read-only checks for multiple ADMIN assignments, duplicate active membership rows, overlapping approved appointments for the same user/role, and unresolved Prisma migration failures.
- Manual `backup`: same encrypted backup and isolated restore verification as the nightly run.
- Manual `migrate`: requires the exact confirmation string `APPLY_PRODUCTION_MIGRATIONS`, then captures row counts for all existing application tables, performs preflight, creates and verifies an encrypted backup, applies Prisma migrations, checks that no pre-existing table has lost rows, and verifies Prisma migration status.

The row-count guard permits normal concurrent inserts but fails if an existing table disappears or its row count decreases. It is a loss-detection guard, not a substitute for a maintenance window or a byte-for-byte comparison. The workflow excludes Prisma's own migration ledger from row-count comparison.

All database jobs use the dedicated self-hosted runner labels `self-hosted, linux, x64, spk-db-network`. The runner must be able to reach the production PostgreSQL endpoint and have Docker access. No production connection string or backup key is written to logs. `deploy/scripts/verify-postgres-restore.sh` performs exact source/restore table-count comparison and checks append-only audit guards; `deploy/scripts/test-postgres-backup-restore.sh` and `deploy/scripts/test-role-appointment-concurrency.sh` run only in disposable CI databases.

## One-time GitHub configuration

Create two GitHub Actions Environments:

### `production-backup`

Do not add required reviewers if nightly backups must run unattended. Configure these environment variables:

- `BACKUP_AGE_RECIPIENT`: age public recipient, beginning with `age1...`.
- `BACKUP_S3_BUCKET`: dedicated private backup bucket.
- `BACKUP_S3_ENDPOINT`: S3-compatible endpoint URL.
- `BACKUP_S3_REGION`: provider region.
- `BACKUP_S3_PREFIX`: optional prefix, e.g. `spk/production`.
- `BACKUP_RETENTION_DAYS`: optional retention in days (default 90, minimum 30).
- `POSTGRES_CLIENT_IMAGE`: PostgreSQL client/server image matching the database major version (default `postgres:16` for the current deployment).

Configure these environment secrets:

- `BACKUP_DATABASE_URL`: PostgreSQL URL for the read-only backup/audit connection. Prefer a dedicated backup role with CONNECT, schema USAGE, and SELECT on all required tables; do not reuse the application runtime role.
- `BACKUP_AGE_IDENTITY`: private age identity generated for this backup set.
- `BACKUP_S3_ACCESS_KEY_ID` and `BACKUP_S3_SECRET_ACCESS_KEY`: bucket-scoped credentials with object read/write access.

### `database`

Used for manual read-only audit. Configure `BACKUP_DATABASE_URL` as an environment secret with read-only access, plus the backup variables/secrets listed above if the environment will also run a manual backup. The audit workflow does not need migration privileges.

### `production-migrations`

Configure **required reviewers** (at least one authorized cooperative representative) and prevent self-review where GitHub plan/settings allow it. This environment is the second human approval gate for schema changes.

Configure `MIGRATION_DATABASE_URL` as an environment secret. It must authenticate as a dedicated `spk_migrator`, use TLS (`sslmode=require` or stronger), and point to the same database as the application runtime connection. Also configure `BACKUP_DATABASE_URL` as a separate read-only backup connection, plus the same age and S3 variables/secrets used by `production-backup`. GitHub environment secrets are not shared between environments.

## Generate the age key

On a trusted administrator workstation:

```bash
age-keygen -o spk-production-backup-agekey.txt
age-keygen -y spk-production-backup-agekey.txt
```

Store the private key file contents in `BACKUP_AGE_IDENTITY`. Store only the public `age1...` recipient output in `BACKUP_AGE_RECIPIENT`. Keep a separate offline copy of the private identity in the cooperative's secure recovery location. Losing it makes encrypted backups unrecoverable.

## Runner requirements

The protected runner must have:

- Docker Engine and permission to run a disposable `postgres:16` container with `--network none`.
- `git` 2.29+ with SHA-256 object-format support.
- Node.js 22, pnpm 9.15.0.
- PostgreSQL client tools (`psql`, `pg_dump`, `pg_restore`), `age`, and AWS CLI v2.
- Network access to the production database and configured S3 endpoint.

The workflow fails closed if any required setting or tool is missing. Do not expose this runner to untrusted pull-request workflows.

## Approval and first production run

1. Configure both environments, credentials, protected runner and S3 bucket lifecycle/retention policy.
2. Run manual `audit` and review its logs before any schema change.
3. Run manual `backup`; verify `ENCRYPTED_BACKUP_OK` and `ISOLATED_RESTORE_OK`.
4. Only then request a separately approved migration window. A reviewer must approve the `production-migrations` environment, and the operator must enter `APPLY_PRODUCTION_MIGRATIONS`.
5. Confirm `DATA_COUNT_GUARD_OK` and `prisma migrate status` after the run.

The workflow does not automatically reconcile legacy duplicate ADMIN or membership rows. If the audit finds them, stop and resolve the records through a separately documented, approved process before migration.

## Current deployment boundary

Adding this automation does not execute it. No production audit, backup, migration, deployment, or database write is performed by a pull-request CI run. The first production operation remains blocked until the protected runner and environment credentials are configured and the workflow is explicitly started.

## Linux host scheduling (Yandex Cloud, Timeweb, or another provider)

The scripts use environment variables, Node.js for safe PostgreSQL URI normalization, Docker with a PostgreSQL client image matching the database major version, and standard PostgreSQL/AWS-compatible tools; they do not depend on a Yandex or Timeweb API. For a Linux host, install the repository under a stable path, create a dedicated backup account with Docker access only if containerized restore verification is used, and place secrets in a root-owned environment file (mode 0600). Do not put secrets in cron entries or repository files.

Templates:
- `deploy/systemd/spk-production-db-backup.service`
- `deploy/systemd/spk-production-db-backup.timer`
- `deploy/cron/spk-production-db-backup.cron`
- `deploy/scripts/run-production-db-ops.sh` (loads the protected env file for cron)

Before enabling the systemd timer, edit the example working directory and set at least `DATABASE_URL`, `BACKUP_DATABASE_URL` (if different), `BACKUP_AGE_RECIPIENT`, `BACKUP_AGE_IDENTITY`, S3 endpoint/bucket/region/access credentials, and `PROD_DB_WORK_DIR=/var/lib/spk-production-db-ops` in `/etc/spk/production-db-ops.env`. Restrict the file to root and the service account. Then validate the read-only preflight manually:

```bash
sudo -u spk-backup env ENV_FILE=/etc/spk/production-db-ops.env \
  bash /opt/spk-khoroshovo-1/deploy/scripts/production-db-ops.sh audit
```

For systemd, install the unit files into `/etc/systemd/system/`, adjust paths and account names, then run `systemctl daemon-reload`, `systemctl enable --now spk-production-db-backup.timer`, and inspect `systemctl list-timers` / `journalctl -u spk-production-db-backup.service`. For cron, install the supplied schedule under the dedicated service account; the entry calls `run-production-db-ops.sh`, which reads the protected `/etc/spk/production-db-ops.env` file. Grant the service account read access to that file without making it world-readable, and create `/var/log/spk-production-db-backup.log` with write access for that account; the cron template appends every run to that log. Enable the schedule only after the same audit and a successful manual backup/restore check. Keep backup storage outside the application disk and verify provider-side object versioning/lifecycle separately.
