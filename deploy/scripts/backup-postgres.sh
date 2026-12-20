#!/usr/bin/env bash
set -Eeuo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/.env}"
[[ -r "$ENV_FILE" ]] || { echo "ERROR: set ENV_FILE to private .env" >&2; exit 1; }
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
: "${S3_BUCKET:?S3_BUCKET required}"
: "${S3_ACCESS_KEY_ID:?S3_ACCESS_KEY_ID required}"
: "${S3_SECRET_ACCESS_KEY:?S3_SECRET_ACCESS_KEY required}"
: "${S3_ENDPOINT:?S3_ENDPOINT required}"
: "${S3_REGION:?S3_REGION required}"
BACKUP_DIR="${BACKUP_DIR:-$ROOT_DIR/backups}"
KEEP="${BACKUP_KEEP:-3}"
FILES_PATH="${BACKUP_FILES_PATH:-}"
[[ "$KEEP" =~ ^[2-3]$ ]] || { echo "ERROR: BACKUP_KEEP must be 2 or 3" >&2; exit 1; }
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TMP="$(mktemp "$BACKUP_DIR/.postgres-$STAMP.XXXXXX.dump")"
WORK="$(mktemp -d "$BACKUP_DIR/.work-$STAMP.XXXXXX")"
cleanup() { rm -f "$TMP"; rm -rf "$WORK"; }
trap cleanup EXIT
COMPOSE_FILE="${COMPOSE_FILE:-deploy/docker-compose.prod.yml}"
CID="$(docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" ps -q postgres)"
[[ -n "$CID" ]] || { echo "ERROR: postgres container is not running" >&2; exit 1; }
docker exec "$CID" sh -ec 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$TMP"
[[ -s "$TMP" ]] || { echo "ERROR: empty dump" >&2; exit 1; }
docker run --rm -i --network none -v "$WORK:/work" postgres:16 sh -ec 'cat > /work/check.dump && pg_restore --list /work/check.dump >/dev/null' < "$TMP"
cp "$TMP" "$WORK/postgres-$STAMP.dump"
(cd "$WORK" && sha256sum "postgres-$STAMP.dump" > "postgres-$STAMP.dump.sha256")
if [[ -n "$FILES_PATH" ]]; then
  [[ -d "$FILES_PATH" ]] || { echo "ERROR: BACKUP_FILES_PATH is not a directory" >&2; exit 1; }
  tar -czf "$WORK/files-$STAMP.tar.gz" -C "$FILES_PATH" .
  (cd "$WORK" && sha256sum "files-$STAMP.tar.gz" >> "postgres-$STAMP.dump.sha256")
fi
FINAL="$BACKUP_DIR/postgres-$STAMP.dump"
install -m 0600 "$TMP" "$FINAL"
cp "$WORK/postgres-$STAMP.dump.sha256" "$FINAL.sha256"
if [[ -f "$WORK/files-$STAMP.tar.gz" ]]; then install -m 0600 "$WORK/files-$STAMP.tar.gz" "$BACKUP_DIR/files-$STAMP.tar.gz"; fi
docker run --rm --network host -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_DEFAULT_REGION="$S3_REGION" -v "$WORK:/backup:ro" amazon/aws-cli:2 s3 cp "/backup/postgres-$STAMP.dump" "s3://$S3_BUCKET/${S3_PREFIX:-production}/$STAMP/postgres.dump" --endpoint-url "$S3_ENDPOINT"
docker run --rm --network host -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_DEFAULT_REGION="$S3_REGION" -v "$WORK:/backup:ro" amazon/aws-cli:2 s3 cp "/backup/postgres-$STAMP.dump.sha256" "s3://$S3_BUCKET/${S3_PREFIX:-production}/$STAMP/postgres.dump.sha256" --endpoint-url "$S3_ENDPOINT"
if [[ -f "$WORK/files-$STAMP.tar.gz" ]]; then
  docker run --rm --network host -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_DEFAULT_REGION="$S3_REGION" -v "$WORK:/backup:ro" amazon/aws-cli:2 s3 cp "/backup/files-$STAMP.tar.gz" "s3://$S3_BUCKET/${S3_PREFIX:-production}/$STAMP/files.tar.gz" --endpoint-url "$S3_ENDPOINT"
fi
MARKER="${BACKUP_SUCCESS_MARKER:-$BACKUP_DIR/last_success_epoch}"
printf '%s\n' "$(date +%s)" > "$MARKER.tmp"
mv "$MARKER.tmp" "$MARKER"
METRICS="$ROOT_DIR/deploy/monitoring/node-exporter-textfile"
mkdir -p "$METRICS"
printf 'spk_backup_last_success_timestamp_seconds %s\n' "$(date +%s)" > "$METRICS/backup.prom.tmp"
mv "$METRICS/backup.prom.tmp" "$METRICS/backup.prom"
mapfile -t OLD < <(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'postgres-*.dump' -printf '%T@ %p\n' | sort -rn | awk -v n="$KEEP" 'NR>n {sub(/^[^ ]+ /,""); print}')
for file in "${OLD[@]}"; do
  if [[ -s "$file.sha256" ]] && (cd "$BACKUP_DIR" && sha256sum --check "$(basename "$file").sha256" >/dev/null 2>&1); then
    stamp="${file##*postgres-}"
    stamp="${stamp%.dump}"
    rm -f -- "$file" "$file.sha256" "$BACKUP_DIR/files-$stamp.tar.gz"
  fi
done
echo "BACKUP_OK timestamp=$STAMP"
