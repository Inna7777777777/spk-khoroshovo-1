#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"
COMPOSE_FILE="${COMPOSE_FILE:-deploy/docker-compose.prod.yml}"
BACKUP_DIR="${1:-$ROOT_DIR/backups/$(date -u +%Y%m%dT%H%M%SZ)}"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

if [[ ! -f .env ]]; then echo "ERROR: .env not found in $ROOT_DIR" >&2; exit 1; fi

docker compose -f "$COMPOSE_FILE" exec -T postgres sh -ec 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$BACKUP_DIR/postgres.dump"
test -s "$BACKUP_DIR/postgres.dump"

PROJECT_NAME="${COMPOSE_PROJECT_NAME:-spk-khoroshovo1}"
VOLUME_NAME="${PROJECT_NAME}_app_storage"
docker volume inspect "$VOLUME_NAME" >/dev/null 2>&1 || docker volume create "$VOLUME_NAME" >/dev/null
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
