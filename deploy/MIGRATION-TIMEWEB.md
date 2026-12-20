# Migration runbook: Timeweb (4 GiB RAM / 2 vCPU / 60–80 GB NVMe)

This runbook is provider-neutral except for destination sizing. Do not run the monitoring profile on the current 1.918 GiB Yandex VM. Keep the source VM and its volumes until migration acceptance.

## 1. Prepare the destination

1. Provision supported Ubuntu LTS with at least 4 GiB RAM, 2 vCPU and 60–80 GB NVMe. Reserve space for PostgreSQL, application files, 15-day metrics and backups.
2. Configure SSH keys, a non-root deployment account with Docker access, firewall (80/443 and only required LiveKit/MediaMTX ports), security updates and time synchronization.
3. Install Docker Engine, Compose v2, Git, bash, curl, openssl and gettext-base. ShellCheck is recommended.

## 2. Transfer configuration and secrets

1. Create private destination .env with mode 0600. Transfer current production .env over a protected channel; preserve values, then update host-specific URLs, APP_DOMAIN, LIVEKIT_URL and storage paths as required.
2. Configure S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_PREFIX and optional BACKUP_FILES_PATH. Use a restricted bucket with encryption and lifecycle retention.
3. Set ALERT_WEBHOOK_URL and GRAFANA_ADMIN_PASSWORD privately. Never put secrets in Git, shell history, logs or support messages.
4. Validate Compose without printing environment values: docker compose --env-file .env -f deploy/docker-compose.prod.yml config --quiet.

## 3. Final backup and transfer

1. Announce a maintenance window and pause user writes at the application layer. PostgreSQL remains running during pg_dump.
2. Run ENV_FILE=/path/to/source/.env bash deploy/scripts/backup-postgres.sh. Confirm BACKUP_OK, checksum sidecar and pg_restore --list validation.
3. Transfer the dump, checksum and application files securely to the destination. Keep the source unchanged.
4. For strict cutover, pause writes, take one final pg_dump -Fc, transfer it and restore into a fresh destination database. Do not restore over a non-empty production database.

## 4. Start destination production stack

1. Point DNS only when ready for Caddy certificate issuance; verify the destination firewall permits required traffic.
2. Start production: docker compose --env-file .env -f deploy/docker-compose.prod.yml up -d --build.
3. Wait for PostgreSQL health, restore into the fresh database using pg_restore --exit-on-error --no-owner --no-privileges, restore application files to the corresponding persistent storage and run the repository's approved Prisma migration procedure.
4. Verify container health, /, /api/health, /api/ready, /api/auth/captcha, login and representative read/write flows. Do not switch DNS before acceptance.

## 5. Enable monitoring on Timeweb only

1. Install gettext-base; export APP_DOMAIN and ALERT_WEBHOOK_URL from the private environment when running the renderer.
2. Render generated configs from a shell-compatible private .env, then run sudo --preserve-env=APP_DOMAIN,ALERT_WEBHOOK_URL bash deploy/monitoring/render-config.sh. The renderer stores the two private configs readable only by the monitoring container UID; never echo the environment.
3. Validate and start the combined stack using both Compose files and --profile monitoring. First run config --quiet, then up -d.
4. Confirm loopback-only listeners with ss -lntp and addresses 127.0.0.1:3000, 127.0.0.1:9090 and 127.0.0.1:9093. Use an SSH tunnel or authenticated reverse proxy for access; do not publish these ports.
5. Set a private Grafana admin password, test Alertmanager delivery and confirm blackbox checks and node metrics.

## 6. Enable systemd timers

1. Review units and adjust User, Group, WorkingDirectory and EnvironmentFile for the destination account and repository path.
2. Copy deploy/systemd/spk-*.service and *.timer into /etc/systemd/system. Keep .env outside Git and mode 0600.
3. After manual tests, run systemctl daemon-reload and enable --now spk-backup.timer spk-restore-test.timer spk-watchdog.timer spk-cleanup.timer.
4. Inspect systemctl list-timers 'spk-*' and journalctl for each service. Verify S3 backup and weekly restore test.
5. Ensure outbound HTTPS to S3 works and at least one independently verified off-host backup exists.

## 7. DNS cutover and rollback

1. Lower DNS TTL in advance; point application and media hostnames to destination during cutover.
2. Verify TLS, four public probes, authentication, media paths, uploads, backup and alert delivery.
3. Keep source powered on and unchanged for the rollback window. If acceptance fails, freeze writes and switch DNS back; reconcile writes before reopening source.
4. Retire the source only under a separate approved change. This PR never deletes source volumes or backups.
