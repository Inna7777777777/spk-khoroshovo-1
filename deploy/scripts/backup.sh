#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"
COMPOSE_FILE="${COMPOSE_FILE:-deploy/docker-compose.prod.yml}"
BACKUP_DIR="${1:-$ROOT_DIR/backups/$(date -u +%Y%m%dT%H%M%SZ)}"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

if [[ ! -f .env ]]; then echo "ERROR: .env not found in $ROOT_DIR" >&2; exit 1; fi
set -a; source .env; set +a
: "${POSTGRES_USER:=spk}"
: "${POSTGRES_DB:=spk}"

docker compose -f "$COMPOSE_FILE" exec -T postgres sh -ec 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$BACKUP_DIR/postgres.dump"
test -s "$BACKUP_DIR/postgres.dump"

VOLUME_NAME="$(docker volume ls -q --filter label=com.docker.compose.volume=app_storage --filter label=com.docker.compose.project=spk-khoroshovo1 | head -n1)"
if [[ -z "$VOLUME_NAME" ]]; then
  echo "ERROR: named app_storage volume not found; start the production Compose stack first." >&2
  exit 1
fi

docker run --rm -v "$VOLUME_NAME:/data:ro" -v "$BACKUP_DIR:/backup" alpine:3.20 \
  sh -ec 'tar -czf /backup/app_storage.tar.gz -C /data .'
test -s "$BACKUP_DIR/app_storage.tar.gz"

(
  cd "$BACKUP_DIR"
  sha256sum postgres.dump app_storage.tar.gz > SHA256SUMS
)
echo "Backup completed: $BACKUP_DIR"
echo "Keep this directory encrypted and outside the Git repository."
