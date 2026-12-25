# Encrypted Google Drive backup rollout

The repository's PostgreSQL export command produces an age-encrypted artifact and a SHA-256 sidecar in the private operation directory. The new uploader accepts only that already-encrypted `.age` file; it does not connect to PostgreSQL, create dumps, or run migrations.

## Required host setup (not performed by CI or this change)

1. Install a pinned, verified rclone release on the backup host.
2. Create three independent rclone remotes, each authenticated to a different Google account with upload/download/list access to its dedicated backup folder.
3. Keep the rclone config file outside the repository, owned by the backup service account, mode `0600`. Never paste OAuth refresh tokens into chat, GitHub issues, source files or workflow logs.
4. Confirm each account has sufficient free quota. A 15 GB account can fill; the job intentionally fails closed rather than silently dropping a destination.
5. Set these non-secret environment values in the host's protected backup environment:
   - `RCLONE_CONFIG=/etc/spk/rclone.conf`
   - `BACKUP_DRIVE_REMOTE_1=spk_drive_1`
   - `BACKUP_DRIVE_REMOTE_2=spk_drive_2`
   - `BACKUP_DRIVE_REMOTE_3=spk_drive_3`
   - `BACKUP_DRIVE_PATH=SPK/production` (optional)
6. First create the encrypted export using the existing guarded `production-db-ops.sh backup_export` operation, then pass the resulting `latest-export.dump.age` to `upload-encrypted-backup-to-drives.sh`.

## Uploader guarantees

- Requires exactly three distinct configured rclone remote names.
- Requires a private rclone config file (no group/world permissions).
- Uploads the encrypted artifact and SHA-256 sidecar to each remote.
- Downloads both objects back and verifies the sidecar and artifact hash for each destination.
- Stops on the first failure and reports which numbered destination failed; it does not claim success unless all three copies verify.
- Does not delete older backups. Retention is deliberately not automated until restore testing, account quotas and retention policy are agreed.
- Does not run automatically, schedule jobs, access production, create a database dump or perform a restore.

## Restore procedure (isolated only)

1. Download the chosen `.age` artifact and its `.sha256` sidecar from one Drive remote.
2. Verify SHA-256 before decrypting.
3. Decrypt with the separately secured age identity into a private temporary directory.
4. Restore into a newly created disposable PostgreSQL container/database using the existing isolated restore procedure. Never target the live production database.
5. Compare schema/table inventory, row counts and critical audit data; retain the restore report without personal data.

## Validation

The CI test uses a fake local rclone executable and temporary directories. It verifies three independent destinations, read-back integrity, and rejection of duplicate remotes. No Google account, token, production host or real Drive is accessed.
