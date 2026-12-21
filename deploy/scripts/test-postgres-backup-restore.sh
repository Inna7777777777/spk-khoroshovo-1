#!/usr/bin/env bash
# Full logical dump/restore verification for an already-migrated disposable CI database.
# Use a PostgreSQL 16 client image against the PostgreSQL 16 service to avoid
# newer pg_dump emitting settings unknown to older restore targets.
set -Eeuo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
DATABASE_URL="$(node -e 'const u=new URL(process.argv[1]); u.searchParams.delete("schema"); process.stdout.write(u.toString())' "$DATABASE_URL")"
command -v docker >/dev/null
command -v psql >/dev/null
RESTORE_DB="${RESTORE_DB:-spk_restore_ci}"
RESTORE_DATABASE_URL="${RESTORE_DATABASE_URL:-}"
if [[ -z "$RESTORE_DATABASE_URL" ]]; then
  RESTORE_DATABASE_URL="$(node -e 'const u=new URL(process.argv[1]); u.pathname="/"+process.argv[2]; u.searchParams.delete("schema"); process.stdout.write(u.toString())' "$DATABASE_URL" "$RESTORE_DB")"
else
  RESTORE_DATABASE_URL="$(node -e 'const u=new URL(process.argv[1]); u.searchParams.delete("schema"); process.stdout.write(u.toString())' "$RESTORE_DATABASE_URL")"
fi
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$RESTORE_DB\""
export DATABASE_URL RESTORE_DATABASE_URL
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
DB_CLIENT_IMAGE="${POSTGRES_CLIENT_IMAGE:-postgres:16}"
docker run --rm --network host -e DATABASE_URL -e RESTORE_DATABASE_URL \
  -v "$WORK:/backup" "$DB_CLIENT_IMAGE" sh -ec '
    pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl --file=/backup/production.dump
    test -s /backup/production.dump
    pg_restore --list /backup/production.dump >/dev/null
    pg_restore --exit-on-error --no-owner --no-privileges --dbname="$RESTORE_DATABASE_URL" /backup/production.dump
  '
SOURCE_DATABASE_URL="$DATABASE_URL" RESTORE_DATABASE_URL="$RESTORE_DATABASE_URL" \
  bash deploy/scripts/verify-postgres-restore.sh
