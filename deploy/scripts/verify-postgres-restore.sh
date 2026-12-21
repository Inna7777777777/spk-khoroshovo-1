#!/usr/bin/env bash
# Verify a restore against an isolated disposable database. Supports DATABASE_URL
# or standard libpq PGHOST/PGPORT/PGDATABASE/PGUSER/PGPASSWORD variables.
set -Eeuo pipefail
if [[ -z "${SOURCE_DATABASE_URL:-}" && -z "${SOURCE_PGDATABASE:-}" ]]; then
  echo "SOURCE_DATABASE_URL or SOURCE_PGDATABASE is required" >&2; exit 2
fi
if [[ -z "${RESTORE_DATABASE_URL:-}" && -z "${RESTORE_PGDATABASE:-}" ]]; then
  echo "RESTORE_DATABASE_URL or RESTORE_PGDATABASE is required" >&2; exit 2
fi
command -v psql >/dev/null

source_psql() {
  if [[ -n "${SOURCE_DATABASE_URL:-}" ]]; then
    psql "$SOURCE_DATABASE_URL" -X -v ON_ERROR_STOP=1 "$@"
  else
    PGDATABASE="$SOURCE_PGDATABASE" psql -X -v ON_ERROR_STOP=1 "$@"
  fi
}
restore_psql() {
  if [[ -n "${RESTORE_DATABASE_URL:-}" ]]; then
    psql "$RESTORE_DATABASE_URL" -X -v ON_ERROR_STOP=1 "$@"
  else
    PGDATABASE="$RESTORE_PGDATABASE" psql -X -v ON_ERROR_STOP=1 "$@"
  fi
}
count_manifest() {
  local role="$1" sql
  if [[ "$role" == source ]]; then
    sql="$(source_psql -At -c "
      SELECT string_agg(
        format('SELECT %L::text AS schema_name, %L::text AS table_name, count(*)::bigint AS row_count FROM %I.%I',
          schemaname, tablename, schemaname, tablename),
        ' UNION ALL '
      )
      FROM pg_catalog.pg_tables
      WHERE schemaname NOT IN ('pg_catalog','information_schema')
    ")"
    [[ -n "$sql" ]] || { echo "No source user tables found" >&2; return 1; }
    source_psql -At -F '|' -c "$sql ORDER BY 1,2"
  else
    sql="$(restore_psql -At -c "
      SELECT string_agg(
        format('SELECT %L::text AS schema_name, %L::text AS table_name, count(*)::bigint AS row_count FROM %I.%I',
          schemaname, tablename, schemaname, tablename),
        ' UNION ALL '
      )
      FROM pg_catalog.pg_tables
      WHERE schemaname NOT IN ('pg_catalog','information_schema')
    ")"
    [[ -n "$sql" ]] || { echo "No restored user tables found" >&2; return 1; }
    restore_psql -At -F '|' -c "$sql ORDER BY 1,2"
  fi
}
SOURCE_COUNTS="$(mktemp)"
RESTORE_COUNTS="$(mktemp)"
trap 'rm -f "$SOURCE_COUNTS" "$RESTORE_COUNTS"' EXIT
count_manifest source > "$SOURCE_COUNTS"
count_manifest restore > "$RESTORE_COUNTS"
diff -u "$SOURCE_COUNTS" "$RESTORE_COUNTS"
TABLES="$(wc -l < "$SOURCE_COUNTS" | tr -d ' ')"
[[ "$TABLES" =~ ^[1-9][0-9]*$ ]] || { echo "Restore contains no user tables" >&2; exit 1; }

# Compare full serialized rows, not only counts, for the immutable audit history
# and the session-revocation ledger.
for table in 'public.audit_logs' 'public."RevokedSession"'; do
  source_exists="$(source_psql -At -c "SELECT to_regclass('$table') IS NOT NULL")"
  restore_exists="$(restore_psql -At -c "SELECT to_regclass('$table') IS NOT NULL")"
  [[ "$source_exists" == t && "$restore_exists" == t ]] || { echo "Required table missing: $table" >&2; exit 1; }
done
SOURCE_AUDIT="$(source_psql -At -c "SELECT count(*)::text || '|' || md5(COALESCE(string_agg(to_jsonb(t)::text, E'\\n' ORDER BY t.id), '')) FROM public.audit_logs t")"
RESTORE_AUDIT="$(restore_psql -At -c "SELECT count(*)::text || '|' || md5(COALESCE(string_agg(to_jsonb(t)::text, E'\\n' ORDER BY t.id), '')) FROM public.audit_logs t")"
[[ "$SOURCE_AUDIT" == "$RESTORE_AUDIT" ]] || { echo "AUDIT_DATA_MISMATCH" >&2; exit 1; }
SOURCE_REVOKED="$(source_psql -At -c "SELECT count(*)::text || '|' || md5(COALESCE(string_agg(to_jsonb(t)::text, E'\\n' ORDER BY t.id), '')) FROM public.\"RevokedSession\" t")"
RESTORE_REVOKED="$(restore_psql -At -c "SELECT count(*)::text || '|' || md5(COALESCE(string_agg(to_jsonb(t)::text, E'\\n' ORDER BY t.id), '')) FROM public.\"RevokedSession\" t")"
[[ "$SOURCE_REVOKED" == "$RESTORE_REVOKED" ]] || { echo "REVOKED_SESSION_DATA_MISMATCH" >&2; exit 1; }

# Probe append-only triggers on the restored copy only.
PROBE_ID="restore-immutability-probe-$(cat /proc/sys/kernel/random/uuid)"
restore_psql -c "INSERT INTO public.audit_logs (id, action, entity) VALUES ('$PROBE_ID', 'RESTORE_IMMUTABILITY_PROBE', 'AuditLog')"
restore_psql <<SQL
DO \\$audit\\$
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
\\$audit\\$;
SQL
echo "RESTORE_VERIFICATION_OK tables=$TABLES row_counts=identical audit_rows=identical revoked_sessions=identical audit_append_only=verified"
