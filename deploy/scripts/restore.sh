#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"
COMPOSE_FILE="${COMPOSE_FILE:-deploy/docker-compose.prod.yml}"
BACKUP_DIR="${1:?Usage: restore.sh /path/to/backup-directory}"
BACKUP_DIR="$(cd "$BACKUP_DIR" && pwd)"

if [[ ! -f "$BACKUP_DIR/SHA256SUMS" ]]; then echo "ERROR: SHA256SUMS not found." >&2; exit 1; fi
(
  cd "$BACKUP_DIR"
  sha256sum --check SHA256SUMS
)
if [[ ! -f .env ]]; then echo "ERROR: configure .env before restore." >&2; exit 1; fi
set -a; source .env; set +a
: "${POSTGRES_USER:=spk}"
: "${POSTGRES_DB:=spk}"

docker compose -f "$COMPOSE_FILE" up -d postgres
docker compose -f "$COMPOSE_FILE" exec -T postgres pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"

VOLUME_NAME="$(docker volume ls -q --filter label=com.docker.compose.volume=app_storage --filter label=com.docker.compose.project=spk-khoroshovo1 | head -n1)"
if [[ -z "$VOLUME_NAME" ]]; then
  echo "ERROR: app_storage volume not found. Ensure deploy/docker-compose.prod.yml declares it." >&2
  exit 1
fi

echo "WARNING: PostgreSQL restore targets the configured database; use a fresh/empty target database."
read -r -p "Type RESTORE to continue: " CONFIRM
[[ "$CONFIRM" == "RESTORE" ]] || { echo "Cancelled."; exit 1; }

docker compose -f "$COMPOSE_FILE" exec -T postgres sh -ec 'pg_restore --exit-on-error --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$BACKUP_DIR/postgres.dump"

docker run --rm -v "$VOLUME_NAME:/data" -v "$BACKUP_DIR:/backup:ro" alpine:3.20 \
  sh -ec 'tar -xzf /backup/app_storage.tar.gz -C /data'
echo "Database and app_storage restored. Run Prisma migrations and start the full stack."
