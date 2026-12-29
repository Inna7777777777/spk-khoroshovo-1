# PostgreSQL encrypted backup and off-server copy

## Chosen storage model

- GitHub is the source of truth for application code, deployment configuration and operational documentation. It is not the durable database-backup store.
- The VPS creates a PostgreSQL custom-format dump, encrypts it with the existing age recipient, removes the plaintext dump, and verifies restoration in an isolated, network-disabled PostgreSQL container.
- A manually requested GitHub Actions run publishes the encrypted dump, SHA-256 checksum and a separately passphrase-encrypted recovery identity as a short-lived Actions artifact (30 days).
- Download that artifact to the tablet, verify the checksum, and copy the complete artifact contents to Google Drive. Keep the recovery passphrase separately; never store it beside the archive.
- The age identity remains protected on the VPS. The artifact contains only its passphrase-encrypted export. The private key and plaintext database dump must never be committed to GitHub.

## Create a portable backup

1. Open the repository's **Actions** tab.
2. Select **Production PostgreSQL operations** and choose **Run workflow** on the `main` branch.
3. Select operation **backup_download** and start the run.
4. Wait until the downloadable-backup job succeeds. A successful job includes a fresh encrypted dump, checksum verification, identity-to-dump decryption verification and an isolated restore test with table row-count comparison.
5. Open that run's **Artifacts** section and download `spk-production-db-backup-<run id>`.
6. On the tablet, extract the downloaded ZIP and keep all three files together:
   - `production.dump.age`
   - `production.dump.age.sha256`
   - `backup-age-identity.txt.enc`
7. Upload the extracted files (or the intact ZIP plus a separate copy of its checksum) to the private Google Drive backup folder. Do not share the folder publicly.
8. Keep the recovery passphrase outside Google Drive and outside the archive. Without it, the encrypted age identity cannot be recovered.

## Important limits

- The GitHub repository is public. Treat every Actions artifact as publicly downloadable: its database dump is age-encrypted and its recovery identity is passphrase-encrypted, but this protection depends on a strong, unique passphrase of at least 32 characters. Store that passphrase offline and never in the same Drive folder as the archive.

- GitHub Actions artifacts expire after 30 days. They are a transfer mechanism, not the long-term backup.
- A successful workflow run does not mean a copy has reached the tablet or Google Drive; verify those copies manually.
- `deploy/cron/spk-production-db-backup.cron` is a server-side configuration template for a nightly encrypted local export and isolated restore test. It is not installed or activated by this PR. A server administrator must install it for the dedicated backup account, configure `/etc/spk/production-db-ops.env` with restricted read access for that account, and ensure the account can use Docker and write the log file. Until those server-side steps are completed and verified, no automatic nightly backup is guaranteed. The local export is not an off-server copy.
- The external S3/Yandex Object Storage upload path is retired. No Yandex bucket, S3 access key, or S3 permission is required for this workflow.
- Production migrations remain blocked until a fresh encrypted backup and isolated restore test have both succeeded.
