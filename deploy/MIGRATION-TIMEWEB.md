# Timeweb VPS migration — safe runbook pointer

> **Superseded.** This older English runbook contains legacy S3 backup settings and instructions to enable systemd backup/restore-test timers. Those steps are not the current approved operating model. Do not execute them on the current Yandex VM or as part of a routine deploy.

Use the current [encrypted migration runbook](./TIMEWEB-MIGRATION.md) as the single source of truth. It describes streaming age encryption for PostgreSQL and the application storage volume, checksum verification, restore into a fresh database/volume, acceptance checks, DNS cutover and rollback.

## Operational safeguards

- No production backup/export, restore, database migration, deployment, monitoring profile, systemd timer or DNS cutover without separate approval.
- The existing production server and its data volumes must remain intact until destination restore and application acceptance have been verified.
- The old provider-assigned public IP is not generally portable to a new provider; expect a new IP and update DNS, TLS and external callback/origin settings.
- GitHub source archives do not contain production PostgreSQL, uploaded files, server-side `.env`, private keys or certificates.
- S3 and systemd timers are optional legacy/alternative infrastructure, not required for the current user-directed copy plan.

Do not use the legacy `backup-postgres.sh` instructions in this file. They require S3 configuration and create local plaintext artifacts before upload; this is not the approved encrypted off-host backup process.
