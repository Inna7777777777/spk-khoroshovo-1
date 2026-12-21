#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"
COMPOSE_FILE="${COMPOSE_FILE:-deploy/docker-compose.prod.yml}"
BACKUP_DIR="${1:?Usage: restore.sh /path/to/backup-directory}"
BACKUP_DIR="$(cd "$BACKUP_DIR" && pwd)"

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

for required in postgres.dump app_storage.tar.gz SHA256SUMS; do
  if [[ ! -s "$BACKUP_DIR/$required" ]]; then
    echo "ERROR: required backup file is missing or empty: $required" >&2
    exit 1
  fi
done
(
  cd "$BACKUP_DIR"
  sha256sum --check SHA256SUMS
)

# Validate the custom-format archive before starting or changing the destination.
docker run --rm -i --network none postgres:16 \
  sh -ec 'cat > /tmp/spk-restore-preflight.dump && pg_restore --list /tmp/spk-restore-preflight.dump >/dev/null' \
  < "$BACKUP_DIR/postgres.dump"

# Validate the storage archive before starting PostgreSQL or prompting for restore.
docker run --rm -v "$BACKUP_DIR:/backup:ro" alpine:3.20 \
  sh -ec 'tar -tzf /backup/app_storage.tar.gz >/dev/null'

docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" up -d postgres
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T postgres \
  sh -ec 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'

# Refuse to restore over a non-empty database. pg_restore is not a merge tool:
# a partial restore into an existing database can leave an inconsistent result.
EXISTING_DB_OBJECTS="$(docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T postgres \
  sh -ec 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT
    (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname NOT IN ('\''pg_catalog'\'','\''information_schema'\'')
        AND n.nspname NOT LIKE '\''pg_toast%'\''
        AND n.nspname NOT LIKE '\''pg_temp_%'\''
        AND n.nspname NOT LIKE '\''pg_toast_temp_%'\''
        AND c.relkind IN ('\''r'\'','\''p'\'','\''S'\'','\''v'\'','\''m'\'','\''f'\''))
    + (SELECT count(*) FROM pg_namespace
      WHERE nspname NOT IN ('\''pg_catalog'\'','\''information_schema'\'','\''public'\'')
        AND nspname NOT LIKE '\''pg_toast%'\''
        AND nspname NOT LIKE '\''pg_temp_%'\''
        AND nspname NOT LIKE '\''pg_toast_temp_%'\'')
    + (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname = '\''public'\'')
    + (SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
      WHERE n.nspname = '\''public'\'' AND t.typtype IN ('\''c'\'','\''d'\'','\''e'\'','\''r'\''))"')"
if [[ ! "$EXISTING_DB_OBJECTS" =~ ^[0-9]+$ ]]; then
  echo "ERROR: could not safely determine whether the target database is empty." >&2
  exit 1
fi
if [[ "$EXISTING_DB_OBJECTS" != "0" ]]; then
  echo "ERROR: target database contains $EXISTING_DB_OBJECTS user objects; restore was stopped without changing database contents." >&2
  echo "Prepare a new empty database and rerun restore.sh. This script never drops or cleans existing objects." >&2
  exit 1
fi

VOLUME_NAME="spk-khoroshovo1_app_storage"
docker volume inspect "$VOLUME_NAME" >/dev/null 2>&1 || docker volume create "$VOLUME_NAME" >/dev/null
if docker run --rm -v "$VOLUME_NAME:/data:ro" alpine:3.20 \
  sh -ec 'test -z "$(find /data -mindepth 1 -print -quit)"'; then
  :
else
  echo "ERROR: app_storage volume is not empty; restore was stopped to avoid mixing or overwriting files." >&2
  echo "Use a new empty app_storage volume for this restore." >&2
  exit 1
fi

echo "Preflight passed: archive is readable, target database has no user objects, and app_storage is empty."
read -r -p "Type RESTORE to continue: " CONFIRM
[[ "$CONFIRM" == "RESTORE" ]] || { echo "Cancelled."; exit 1; }

if ! docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T postgres \
  sh -ec 'pg_restore --exit-on-error --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  < "$BACKUP_DIR/postgres.dump"; then
  echo "WARN: docker compose exec restore failed; trying docker exec against postgres container." >&2
  POSTGRES_CID="$(docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" ps -q postgres 2>/dev/null || true)"
  if [[ -z "$POSTGRES_CID" ]]; then
    POSTGRES_CID="$(docker ps -q --filter 'label=com.docker.compose.service=postgres' | head -n 1)"
  fi
  if [[ -z "$POSTGRES_CID" ]]; then
    echo "ERROR: could not locate a running postgres container." >&2
    exit 1
  fi
  docker exec -i "$POSTGRES_CID" sh -ec \
    'pg_restore --exit-on-error --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
    < "$BACKUP_DIR/postgres.dump"
fi

docker run --rm -v "$VOLUME_NAME:/data" -v "$BACKUP_DIR:/backup:ro" alpine:3.20 \
  sh -ec 'tar -xzf /backup/app_storage.tar.gz -C /data'
echo "Database and app_storage restored. Run Prisma migrations and start the full stack."
