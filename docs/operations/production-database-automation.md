# Production PostgreSQL automation

The production database workflow is deliberately separate from application deployment. It never deploys containers, changes application settings, deletes records, or merges a pull request.

## What the workflow does

File: `.github/workflows/production-db-ops.yml`

- Nightly at 02:17 UTC: runs a read-only preflight, creates a PostgreSQL custom-format dump, encrypts it with age, uploads the encrypted dump and SHA-256 sidecar to S3-compatible storage, checks the remote object size, decrypts it, and restores it into a disposable isolated PostgreSQL 16 container.
- Manual `audit`: read-only checks for multiple ADMIN assignments, duplicate active membership rows, overlapping approved appointments for the same user/role, and unresolved Prisma migration failures.
- Manual `backup`: same encrypted backup and isolated restore verification as the nightly run.
- Manual `migrate`: requires the exact confirmation string `APPLY_PRODUCTION_MIGRATIONS`, then captures row counts for all existing application tables, performs preflight, creates and verifies an encrypted backup, applies Prisma migrations, checks that no pre-existing table has lost rows, and verifies Prisma migration status.

The row-count guard permits normal concurrent inserts but fails if an existing table disappears or its row count decreases. It is a loss-detection guard, not a substitute for a maintenance window or a byte-for-byte comparison. The workflow excludes Prisma's own migration ledger from row-count comparison.

All database jobs use the dedicated self-hosted runner labels `self-hosted, linux, x64, spk-db-network`. The runner must be able to reach the production PostgreSQL endpoint and have Docker access. No production connection string or backup key is written to logs.

## One-time GitHub configuration

Create two GitHub Actions Environments:

### `production-backup`

Do not add required reviewers if nightly backups must run unattended. Configure these environment variables:

- `BACKUP_AGE_RECIPIENT`: age public recipient, beginning with `age1...`.
- `BACKUP_S3_BUCKET`: dedicated private backup bucket.
- `BACKUP_S3_ENDPOINT`: S3-compatible endpoint URL.
- `BACKUP_S3_REGION`: provider region.
- `BACKUP_S3_PREFIX`: optional prefix, e.g. `spk/production`.

Configure these environment secrets:

- `MIGRATION_DATABASE_URL`: PostgreSQL URL for the read-only backup/audit connection. Prefer a dedicated backup role with CONNECT, schema USAGE, and SELECT on all required tables; do not reuse the application runtime role.
- `BACKUP_AGE_IDENTITY`: private age identity generated for this backup set.
- `BACKUP_S3_ACCESS_KEY_ID` and `BACKUP_S3_SECRET_ACCESS_KEY`: bucket-scoped credentials with object read/write access.

### `database`

Configure **required reviewers** (at least one authorized cooperative representative) and prevent self-review where GitHub plan/settings allow it. This environment is used by manual audit and production migration jobs.

Configure `MIGRATION_DATABASE_URL` as an environment secret. For migration it must authenticate as `spk_migrator`, use TLS (`sslmode=require` or stronger), and point to the same database as the application runtime connection.

Also configure the same backup variables and secrets listed above, including `BACKUP_AGE_RECIPIENT`, `BACKUP_AGE_IDENTITY`, and S3 credentials. This duplication is intentional: GitHub environment secrets are not shared between environments.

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
4. Only then request a separately approved migration window. A reviewer must approve the `database` environment, and the operator must enter `APPLY_PRODUCTION_MIGRATIONS`.
5. Confirm `DATA_COUNT_GUARD_OK` and `prisma migrate status` after the run.

The workflow does not automatically reconcile legacy duplicate ADMIN or membership rows. If the audit finds them, stop and resolve the records through a separately documented, approved process before migration.

## Current deployment boundary

Adding this automation does not execute it. No production audit, backup, migration, deployment, or database write is performed by a pull-request CI run. The first production operation remains blocked until the protected runner and environment credentials are configured and the workflow is explicitly started.
