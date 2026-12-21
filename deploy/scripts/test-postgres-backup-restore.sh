#!/usr/bin/env bash
# Full logical dump/restore verification for an already-migrated disposable CI database.
set -Eeuo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
DATABASE_URL="$(node -e 'const u=new URL(process.argv[1]); u.searchParams.delete("schema"); process.stdout.write(u.toString())' "$DATABASE_URL")"
command -v pg_dump >/dev/null
command -v pg_restore >/dev/null
command -v psql >/dev/null
RESTORE_DB="${RESTORE_DB:-spk_restore_ci}"
RESTORE_DATABASE_URL="${RESTORE_DATABASE_URL:-}"
if [[ -z "$RESTORE_DATABASE_URL" ]]; then
  RESTORE_DATABASE_URL="$(node -e 'const u=new URL(process.argv[1]); u.pathname="/"+process.argv[2]; u.searchParams.delete("schema"); process.stdout.write(u.toString())' "$DATABASE_URL" "$RESTORE_DB")"
fi
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$RESTORE_DB\""
DUMP="$(mktemp --suffix=.dump)"
trap 'rm -f "$DUMP"' EXIT
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl --file="$DUMP"
test -s "$DUMP"
pg_restore --list "$DUMP" >/dev/null
pg_restore --exit-on-error --no-owner --no-privileges --dbname="$RESTORE_DATABASE_URL" "$DUMP"
SOURCE_DATABASE_URL="$DATABASE_URL" RESTORE_DATABASE_URL="$RESTORE_DATABASE_URL" \
  bash deploy/scripts/verify-postgres-restore.sh
