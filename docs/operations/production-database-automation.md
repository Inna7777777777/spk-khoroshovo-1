# Production PostgreSQL operations

The production database workflow is manual-only. Pull-request CI validates scripts and migrations against disposable databases; it does not connect to production, create a production backup, deploy containers, or change production rows. There is no scheduled S3 backup job.

## Operations

Workflow: `.github/workflows/production-db-ops.yml`

- **`audit`** — read-only checks for duplicate ADMIN assignments, duplicate active memberships, overlapping approved role appointments, and unresolved Prisma migration failures. It also performs public website health/image checks.
- **`backup_download`** — creates a PostgreSQL custom-format dump on the VPS, encrypts it with age, restores it into isolated PostgreSQL and verifies row counts/audit guards before download, then encrypts the age recovery identity with a separate user-held passphrase and publishes a 30-day artifact. It does not require S3; the artifact is not published if the isolated restore fails.
- **`restore_test`** — verifies the existing downloadable backup by decrypting it on the VPS and restoring it into a disposable PostgreSQL container isolated with `--network none`. It compares every user table's row count and tests the append-only audit guards on the restored copy. It does not create another backup and does not use S3.
- **`backup`** — optional legacy S3 backup path. It requires a configured private S3-compatible bucket and is not used by the default downloadable-backup or migration paths.
- **`migrate`** — protected one-time migration path. It requires the exact confirmation string `APPLY_PRODUCTION_MIGRATIONS` and approval of the `production-migrations` Environment. Before Prisma migrations, it creates a fresh encrypted safety backup and restores it into isolated PostgreSQL. It does not publish another downloadable artifact; the separately downloaded `backup_download` artifact must already be stored safely. Only after the fresh backup and isolated restore succeed does it run `prisma migrate deploy`. It then verifies existing tables have not lost rows and checks Prisma migration status.

The migration job fails closed if the migration-history comparison, encrypted safety backup, isolated restore, reviewer approval, or typed confirmation fails. No S3 bucket or paid object-storage account is required for this path.

## GitHub Environment configuration

### `vps`

Used by `backup_download` and `restore_test`.

Required secrets:
- `VPS_HOST`
- `VPS_USER`
- `VPS_SSH_KEY`
- `VPS_KNOWN_HOSTS`
- `BACKUP_KEY_EXPORT_PASSPHRASE`

The VPS private file `/opt/spk-khoroshovo-1/.env.backup` must contain the age recipient and matching private identity. The workflow reads it remotely; never copy it into GitHub, chat, or a workflow log.

### `production-migrations`

Configure required reviewers and prevent self-review where GitHub plan/settings allow it.

Required secret values:
- `MIGRATION_DATABASE_URL` — dedicated `spk_migrator` connection with TLS.
- `BACKUP_DATABASE_URL` — backup connection to the same production database.
- `BACKUP_AGE_IDENTITY` — private age identity matching the public recipient.


Required variable:
- `BACKUP_AGE_RECIPIENT` — age public recipient beginning with `age1...`.

Optional variable:
- `POSTGRES_CLIENT_IMAGE` — PostgreSQL client/server image matching the database major version (defaults to `postgres:16`).

The user-held passphrase is required only in the `vps` Environment for the downloadable `backup_download` artifact. The protected migration job does not export a recovery-key artifact and does not require this passphrase. Do not put it in repository files, workflow inputs, or chat.

## Protected migration runner

The self-hosted runner labels are `self-hosted, linux, x64, spk-db-network`. It must be on the production database network and have:

- Docker Engine and permission to run a disposable PostgreSQL container with `--network none`;
- Git with SHA-256 object-format support;
- Node.js 22 and pnpm 9.15.0;
- `psql`, `age`, `openssl`, and Docker.

AWS CLI and S3 credentials are not required for the default migration path.

## One-time release sequence

1. Review the read-only audit and resolve any reported data-integrity issue separately.
2. Run `backup_download` from Actions. Download the encrypted artifact to the computer and store a second copy in a private Google Drive folder or another controlled location.
3. The `backup_download` run itself must report `ISOLATED_RESTORE_OK` before publishing the artifact. Verify the downloaded checksum and keep the encrypted artifact and passphrase separately. The standalone `restore_test` operation is optional for later revalidation.
4. Before the migration window, verify the `production-migrations` Environment reviewers, secrets, runner availability, and the exact commit to be migrated.
5. Start `migrate` manually only after the explicit migration approval and after the separately downloaded backup has passed `restore_test`. The job prints the exact pending migration inventory for this commit and stops on unknown, incomplete, or checksum-mismatched production history; it then creates and verifies a fresh encrypted safety backup and isolated restore from the exact pre-migration database state before applying migrations.
6. After the migration run, verify `DATA_COUNT_GUARD_OK` and `prisma migrate status`. The downloadable artifact remains the separately completed `backup_download` run; the migration job does not publish a second artifact.

The row-count guard is a loss-detection control, not a byte-for-byte database comparison. It checks that each pre-existing user table still exists and its row count has not decreased. CI separately applies all checked-in migrations to a disposable PostgreSQL database and tests audit immutability and full dump/restore behavior.

## Safety boundaries

- No production migrations are run by pull-request CI.
- No production deployment is triggered by this workflow.
- The migration step cannot run until migration-history checks, a fresh encrypted safety backup, isolated restore, reviewer approval, and typed confirmation all succeed.
- Do not enable automatic production migration or add S3-only requirements to the no-cost downloadable-backup path.
- Do not run `prisma db seed` against production as part of a migration; the seed is an initialization path, not a production update mechanism.
