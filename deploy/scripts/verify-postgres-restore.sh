#!/usr/bin/env bash
# Compare every user-table row count between a source database and an isolated restore.
# The target must be disposable: this script inserts a temporary audit probe there.
set -Eeuo pipefail
: "${SOURCE_DATABASE_URL:?SOURCE_DATABASE_URL is required}"
: "${RESTORE_DATABASE_URL:?RESTORE_DATABASE_URL is required}"
libpq_url() { node -e 'const u=new URL(process.argv[1]); u.searchParams.delete("schema"); process.stdout.write(u.toString())' "$1"; }
SOURCE_DATABASE_URL="$(libpq_url "$SOURCE_DATABASE_URL")"
RESTORE_DATABASE_URL="$(libpq_url "$RESTORE_DATABASE_URL")"
command -v psql >/dev/null
count_manifest() {
  local url="$1" sql
  sql="$(psql "$url" -X -v ON_ERROR_STOP=1 -At -c "
    SELECT string_agg(
      format('SELECT %L::text AS schema_name, %L::text AS table_name, count(*)::bigint AS row_count FROM %I.%I',
        schemaname, tablename, schemaname, tablename),
      ' UNION ALL '
    )
    FROM pg_catalog.pg_tables
    WHERE schemaname NOT IN ('pg_catalog','information_schema')
    ")"
  [[ -n "$sql" ]] || { echo "No user tables found" >&2; return 1; }
  psql "$url" -X -v ON_ERROR_STOP=1 -At -F '|' -c "$sql ORDER BY 1,2"
}
SOURCE_COUNTS="$(mktemp)"
RESTORE_COUNTS="$(mktemp)"
trap 'rm -f "$SOURCE_COUNTS" "$RESTORE_COUNTS"' EXIT
count_manifest "$SOURCE_DATABASE_URL" > "$SOURCE_COUNTS"
count_manifest "$RESTORE_DATABASE_URL" > "$RESTORE_COUNTS"
if ! diff -u "$SOURCE_COUNTS" "$RESTORE_COUNTS"; then
  echo "RESTORE_ROW_COUNTS_MISMATCH" >&2
  exit 1
fi
TABLES="$(wc -l < "$SOURCE_COUNTS" | tr -d ' ')"
[[ "$TABLES" =~ ^[1-9][0-9]*$ ]] || { echo "Restore contains no user tables" >&2; exit 1; }

AUDIT_EXISTS="$(psql "$RESTORE_DATABASE_URL" -X -v ON_ERROR_STOP=1 -At -c "SELECT to_regclass('public.audit_logs') IS NOT NULL")"
[[ "$AUDIT_EXISTS" == "t" ]] || { echo "Restored database is missing public.audit_logs" >&2; exit 1; }
PROBE_ID="restore-immutability-probe-$(cat /proc/sys/kernel/random/uuid)"
psql "$RESTORE_DATABASE_URL" -X -v ON_ERROR_STOP=1 -c \
  "INSERT INTO public.audit_logs (id, action, entity) VALUES ('$PROBE_ID', 'RESTORE_IMMUTABILITY_PROBE', 'AuditLog')"
psql "$RESTORE_DATABASE_URL" -X -v ON_ERROR_STOP=1 <<SQL
DO \$audit\$
DECLARE blocked boolean;
BEGIN
  blocked := false;
  BEGIN
    UPDATE public.audit_logs SET action = 'MUTATED' WHERE id = '$PROBE_ID';
  EXCEPTION WHEN SQLSTATE '55000' THEN blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Audit UPDATE guard is missing'; END IF;

  blocked := false;
  BEGIN
    DELETE FROM public.audit_logs WHERE id = '$PROBE_ID';
  EXCEPTION WHEN SQLSTATE '55000' THEN blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Audit DELETE guard is missing'; END IF;

  blocked := false;
  BEGIN
    TRUNCATE TABLE public.audit_logs;
  EXCEPTION WHEN SQLSTATE '55000' THEN blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Audit TRUNCATE guard is missing'; END IF;
END
\$audit\$;
SQL
echo "RESTORE_VERIFICATION_OK tables=$TABLES row_counts=identical audit_append_only=verified"
