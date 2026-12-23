# Downloadable encrypted PostgreSQL backup

The \`backup_download\` operation in \`.github/workflows/production-db-ops.yml\` creates a PostgreSQL custom-format dump on the VPS, encrypts it with age, and publishes only encrypted files as a GitHub Actions artifact.

## One-time setup

In GitHub, open **Settings → Environments → vps → Environment secrets** and add:

- \`BACKUP_KEY_EXPORT_PASSPHRASE\`: a long, unique passphrase generated and stored in a password manager. Do not reuse a website, email, or GitHub password. Do not put this passphrase in the repository, workflow inputs, or chat.

The workflow uses this passphrase only to encrypt the age recovery identity before it is included in the artifact. The plaintext identity is removed from the runner workspace before artifact upload.

## Create and download a backup

1. Open **Actions → Production PostgreSQL operations → Run workflow**.
2. Select \`backup_download\` and run it from \`main\` after this change has been reviewed and merged.
3. Open the completed run and download the artifact named \`spk-production-db-backup-...\`.
4. Save the artifact ZIP on the computer and, if desired, upload the ZIP to a private Google Drive folder.
5. Keep the passphrase from \`BACKUP_KEY_EXPORT_PASSPHRASE\` separately in the password manager. The encrypted artifact and the passphrase must not be stored together.

The artifact contains:
- \`production.dump.age\` — encrypted database dump;
- \`production.dump.age.sha256\` — SHA-256 checksums;
- \`backup-age-identity.txt.enc\` — the age private identity encrypted with the separate passphrase.

Artifacts expire after 30 days, so download and store the ZIP outside GitHub promptly.

## Restore preparation

Install OpenSSL and age on a trusted computer. Extract the ZIP, verify the checksums, then decrypt the recovery identity. For example, in a Bash shell:

\`\`\`bash
cd /path/to/extracted-artifact
sha256sum -c production.dump.age.sha256
read -rsp "Backup recovery passphrase: " BACKUP_KEY_EXPORT_PASSPHRASE
echo
export BACKUP_KEY_EXPORT_PASSPHRASE
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 \\
  -in backup-age-identity.txt.enc \\
  -out backup-age-identity.txt \\
  -pass env:BACKUP_KEY_EXPORT_PASSPHRASE
unset BACKUP_KEY_EXPORT_PASSPHRASE
chmod 600 backup-age-identity.txt
age --decrypt --identity backup-age-identity.txt \\
  --output production.dump production.dump.age
\`\`\`

The resulting \`production.dump\` is plaintext database data. Keep it only in a private, access-controlled location, use it for a controlled restore, and securely remove it when no longer needed. Never commit it to Git.

## Safety boundaries

- This workflow does not deploy the application, run Prisma migrations, or change production database rows.
- The production dump is encrypted before transfer to GitHub Actions.
- The recovery identity is encrypted with a separate user-held passphrase.
- Do not run production migrations until a backup has been downloaded, checksums verified, and an isolated restore test has succeeded.
