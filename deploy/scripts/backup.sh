#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"
COMPOSE_FILE="${COMPOSE_FILE:-deploy/docker-compose.prod.yml}"
BACKUP_DIR="${1:-$ROOT_DIR/backups/$(date -u +%Y%m%dT%H%M%SZ)}"

if [[ -n "${ENV_FILE:-}" ]]; then
  :
elif [[ -f "$ROOT_DIR/.env" ]]; then
  ENV_FILE="$ROOT_DIR/.env"
elif [[ -f /opt/spk-khoroshovo-1/.env ]]; then
  ENV_FILE="/opt/spk-khoroshovo-1/.env"
else
  echo "ERROR: .env not found. Set ENV_FILE to the deployment environment file." >&2
  exit 1
fi
if [[ ! -f "$ENV_FILE" || ! -r "$ENV_FILE" ]]; then
  echo "ERROR: ENV_FILE is not a readable file: $ENV_FILE" >&2
  exit 1
fi
ENV_FILE="$(cd "$(dirname "$ENV_FILE")" && pwd)/$(basename "$ENV_FILE")"
export ENV_FILE

mkdir -p "$BACKUP_DIR"
BACKUP_DIR="$(cd "$BACKUP_DIR" && pwd)"
chmod 700 "$BACKUP_DIR"
DUMP_FILE="$BACKUP_DIR/postgres.dump"
rm -f "$DUMP_FILE"

# Prefer Compose exec. The fallback uses the running container directly and never
# evaluates or sources .env; PostgreSQL credentials are read from container env.
if ! docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T postgres \
  sh -ec 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$DUMP_FILE" || [[ ! -s "$DUMP_FILE" ]]; then
  echo "WARN: docker compose exec failed; trying docker exec against postgres container." >&2
  rm -f "$DUMP_FILE"
  POSTGRES_CID="$(docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" ps -q postgres 2>/dev/null || true)"
  if [[ -z "$POSTGRES_CID" ]]; then
    POSTGRES_CID="$(docker ps -q --filter 'label=com.docker.compose.service=postgres' | head -n 1)"
  fi
  if [[ -z "$POSTGRES_CID" ]]; then
    echo "ERROR: could not locate a running postgres container." >&2
    exit 1
  fi
  docker exec "$POSTGRES_CID" sh -ec 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$DUMP_FILE"
fi
if [[ ! -s "$DUMP_FILE" ]]; then
  echo "ERROR: PostgreSQL dump is missing or empty: $DUMP_FILE" >&2
  exit 1
fi

# This Compose project declares the project name explicitly in the YAML.
VOLUME_NAME="spk-khoroshovo1_app_storage"
if ! docker volume inspect "$VOLUME_NAME" >/dev/null 2>&1; then
  echo "ERROR: named app_storage volume not found: $VOLUME_NAME" >&2
  exit 1
fi
docker run --rm -v "$VOLUME_NAME:/data:ro" -v "$BACKUP_DIR:/backup" alpine:3.20 \
  sh -ec 'tar -czf /backup/app_storage.tar.gz -C /data .'
if [[ ! -s "$BACKUP_DIR/app_storage.tar.gz" ]]; then
  echo "ERROR: app_storage archive is missing or empty." >&2
  exit 1
fi

(
  cd "$BACKUP_DIR"
  sha256sum postgres.dump app_storage.tar.gz > SHA256SUMS
)
echo "Backup completed: $BACKUP_DIR"
echo "Keep this directory encrypted and outside the Git repository."
