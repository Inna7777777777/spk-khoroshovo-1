#!/usr/bin/env bash
# Full custom-format dump/restore against a disposable PostgreSQL database.
# Supports DATABASE_URL or PGHOST/PGPORT/PGDATABASE/PGUSER/PGPASSWORD.
# BACKUP_DIR controls where temporary dump and checksum files are staged.
set -Eeuo pipefail
command -v psql >/dev/null
command -v pg_dump >/dev/null
command -v pg_restore >/dev/null
command -v sha256sum >/dev/null
command -v node >/dev/null

SOURCE_URL="${DATABASE_URL:-}"
if [[ -n "$SOURCE_URL" ]]; then
  SOURCE_URL="$(node -e 'const u=new URL(process.argv[1]); u.searchParams.delete("schema"); process.stdout.write(u.toString())' "$SOURCE_URL")"
  SOURCE_DB="$(node -e 'const u=new URL(process.argv[1]); process.stdout.write(decodeURIComponent(u.pathname.slice(1)))' "$SOURCE_URL")"
else
  : "${PGHOST:?PGHOST or DATABASE_URL is required}"
  : "${PGDATABASE:?PGDATABASE or DATABASE_URL is required}"
  : "${PGUSER:?PGUSER or DATABASE_URL is required}"
  SOURCE_DB="$PGDATABASE"
fi
SOURCE_PGDATABASE="$SOURCE_DB"
RESTORE_DB="${RESTORE_DB:-spk_restore_ci_$(date -u +%Y%m%d%H%M%S)_$$}"
[[ "$RESTORE_DB" =~ ^[a-zA-Z_][a-zA-Z0-9_]{0,62}$ ]] || { echo "Invalid RESTORE_DB identifier" >&2; exit 2; }
BACKUP_DIR="${BACKUP_DIR:-${RUNNER_TEMP:-/tmp}/spk-postgres-backup-restore}"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
WORK="$(mktemp -d "$BACKUP_DIR/restore-check.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
DUMP="$WORK/database.dump"
LIST="$WORK/database.dump.list"

source_psql() {
  if [[ -n "$SOURCE_URL" ]]; then psql "$SOURCE_URL" -X -v ON_ERROR_STOP=1 "$@"
  else PGDATABASE="$SOURCE_DB" psql -X -v ON_ERROR_STOP=1 "$@"; fi
}
# Seed explicit test-only audit and revoked-session rows in the disposable source
# database so the restore check proves preservation of non-empty records.
SEED_USER="ci-restore-user-$(cat /proc/sys/kernel/random/uuid)"
SEED_SESSION="ci-restore-revoked-session-$(cat /proc/sys/kernel/random/uuid)"
SEED_AUDIT="ci-restore-audit-$(cat /proc/sys/kernel/random/uuid)"
source_psql <<SQL
INSERT INTO "User" (id, phone, "fullName", "passwordHash")
VALUES ('$SEED_USER', '$SEED_USER', 'CI restore probe', 'not-a-login-hash');
INSERT INTO "RevokedSession" (id, "userId", "revokedAt")
VALUES ('$SEED_SESSION', '$SEED_USER', now());
INSERT INTO public.audit_logs (id, action, entity, "entityId")
VALUES ('$SEED_AUDIT', 'CI_BACKUP_RESTORE_PROBE', 'RevokedSession', '$SEED_SESSION');
SQL
echo "RESTORE_SOURCE_SEED_OK audit_rows=1 revoked_sessions=1"

source_psql -c "CREATE DATABASE \"$RESTORE_DB\" TEMPLATE template0"

if [[ -n "$SOURCE_URL" ]]; then
  pg_dump "$SOURCE_URL" --format=custom --no-owner --no-acl --file="$DUMP"
  RESTORE_URL="$(node -e 'const u=new URL(process.argv[1]); u.pathname="/"+process.argv[2]; process.stdout.write(u.toString())' "$SOURCE_URL" "$RESTORE_DB")"
  pg_restore --exit-on-error --no-owner --no-privileges --dbname="$RESTORE_URL" "$DUMP"
  export RESTORE_DATABASE_URL="$RESTORE_URL"
else
  PGDATABASE="$SOURCE_DB" pg_dump --format=custom --no-owner --no-acl --file="$DUMP"
  PGDATABASE="$RESTORE_DB" pg_restore --exit-on-error --no-owner --no-privileges "$DUMP"
  export RESTORE_PGDATABASE="$RESTORE_DB"
fi
test -s "$DUMP"
pg_restore --list "$DUMP" > "$LIST"
test -s "$LIST"
CHECKSUM="$(sha256sum "$DUMP")"
printf '%s\n' "$CHECKSUM"
echo "PG_DUMP_CUSTOM_OK bytes=$(wc -c < "$DUMP" | tr -d ' ')"
echo "PG_RESTORE_LIST_OK entries=$(grep -c '^[0-9]' "$LIST" || true)"
export SOURCE_DATABASE_URL="$SOURCE_URL" SOURCE_PGDATABASE
bash deploy/scripts/verify-postgres-restore.sh
echo "BACKUP_RESTORE_CYCLE_OK source=$SOURCE_DB target=$RESTORE_DB sha256=${CHECKSUM%% *}"
