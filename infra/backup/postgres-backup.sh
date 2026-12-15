#!/usr/bin/env bash
set -Eeuo pipefail

# Run from the repository root after configuring .env.
# PostgreSQL credentials are read inside the database container; none are stored here.
BACKUP_DIR="${BACKUP_DIR:-./backups/postgres}"
SERVICE="${POSTGRES_SERVICE:-db}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"
OUT="$BACKUP_DIR/spk-postgres-$STAMP.sql.gz"

# Uses the POSTGRES_USER and POSTGRES_DB environment already supplied to the container.
docker compose --env-file .env -f infra/compose.postgres.yml exec -T "$SERVICE" \
  sh -ec 'pg_dump --no-owner --no-privileges -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  | gzip -9 > "$OUT"

test -s "$OUT"
echo "Backup created: $OUT"
