#!/usr/bin/env bash
# Guarded production PostgreSQL operations. Never prints connection strings or row data.
set -Eeuo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
normalize_database_url() {
  node -e 'const u=new URL(process.argv[1]); u.searchParams.delete("schema"); process.stdout.write(u.toString())' "$1"
}
DATABASE_URL="$(normalize_database_url "$DATABASE_URL")"
MODE="${1:-audit}"
WORK_DIR="${PROD_DB_WORK_DIR:-${RUNNER_TEMP:-/tmp}/spk-production-db-ops}"
mkdir -p "$WORK_DIR"
chmod 700 "$WORK_DIR"

psql_safe() {
  psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 "$@"
}

audit() {
  echo "== Production database read-only preflight =="
  psql_safe -c "SELECT current_database() AS database, current_user AS migration_role, current_setting('server_version') AS postgres_version;"
  psql_safe -c "SELECT count(*) AS admin_assignments FROM \"UserRole\" WHERE role = 'ADMIN';"
  cat > "$WORK_DIR/preflight.sql" <<'SQL'
DO $audit$
DECLARE has_overlap boolean := false;
BEGIN
  IF (SELECT count(*) FROM "UserRole" WHERE role = 'ADMIN') > 1 THEN
    RAISE EXCEPTION 'More than one ADMIN assignment exists';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "CooperativeMembership"
    WHERE status = 'ACTIVE'
    GROUP BY "userId" HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate active membership records exist';
  END IF;

  IF to_regclass('public."RoleAppointment"') IS NOT NULL THEN
    EXECUTE $query$
      SELECT EXISTS (
        SELECT 1
        FROM "RoleAppointment" a
        JOIN "RoleAppointment" b
          ON a."userId" = b."userId"
         AND a.role = b.role
         AND a.id < b.id
         AND a.status = 'APPROVED'
         AND b.status = 'APPROVED'
         AND a."validFrom" <= b."validTo"
         AND b."validFrom" <= a."validTo"
      )
    $query$ INTO has_overlap;
    IF has_overlap THEN
      RAISE EXCEPTION 'Overlapping approved role appointment periods exist';
    END IF;
  END IF;

  IF to_regclass('public."_prisma_migrations"') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM "_prisma_migrations"
       WHERE finished_at IS NULL AND rolled_back_at IS NULL AND logs IS NOT NULL
     ) THEN
    RAISE EXCEPTION 'Unresolved failed Prisma migration exists';
  END IF;
END
$audit$;
SQL
  psql_safe -f "$WORK_DIR/preflight.sql"
  echo "AUDIT_OK"
}

snapshot_counts() {
  local output="$1"
  : > "$output"
  while IFS='|' read -r schema table; do
    [[ -n "$schema" && -n "$table" ]] || continue
    local count
    count="$(psql_safe -At -c "SELECT count(*) FROM \"$schema\".\"$table\";")"
    printf '%s|%s|%s\n' "$schema" "$table" "$count" >> "$output"
  done < <(psql_safe -At -F '|' -c "SELECT schemaname, tablename FROM pg_catalog.pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') AND tablename <> '_prisma_migrations' ORDER BY schemaname, tablename;")
}

backup() {
  : "${BACKUP_AGE_RECIPIENT:?BACKUP_AGE_RECIPIENT variable is required}"
  if [[ -n "${BACKUP_DATABASE_URL:-}" ]]; then DATABASE_URL="$(normalize_database_url "$BACKUP_DATABASE_URL")"; fi
  local retention_days="${BACKUP_RETENTION_DAYS:-90}"
  [[ "$retention_days" =~ ^[0-9]+$ ]] && (( retention_days >= 30 )) || {
    echo "BACKUP_RETENTION_DAYS must be an integer of at least 30" >&2; return 1;
  }
  : "${BACKUP_S3_BUCKET:?BACKUP_S3_BUCKET variable is required}"
  : "${BACKUP_S3_ENDPOINT:?BACKUP_S3_ENDPOINT variable is required}"
  : "${BACKUP_S3_REGION:?BACKUP_S3_REGION variable is required}"
  : "${BACKUP_S3_ACCESS_KEY_ID:?BACKUP_S3_ACCESS_KEY_ID secret is required}"
  : "${BACKUP_S3_SECRET_ACCESS_KEY:?BACKUP_S3_SECRET_ACCESS_KEY secret is required}"
  command -v age >/dev/null
  command -v aws >/dev/null
  local stamp dump encrypted checksum key
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  dump="$WORK_DIR/production-$stamp.dump"
  encrypted="$WORK_DIR/production-$stamp.dump.age"
  checksum="$encrypted.sha256"
  key="${BACKUP_S3_PREFIX:-spk/production}/$stamp/production.dump.age"
  snapshot_counts "$WORK_DIR/source-counts.txt"
  pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl --file="$dump"
  test -s "$dump"
  pg_restore --list "$dump" >/dev/null
  age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" --output "$encrypted" "$dump"
  test -s "$encrypted"
  rm -f "$dump"
  (cd "$WORK_DIR" && sha256sum "$(basename "$encrypted")" > "$(basename "$checksum")")
  export AWS_ACCESS_KEY_ID="$BACKUP_S3_ACCESS_KEY_ID"
  export AWS_SECRET_ACCESS_KEY="$BACKUP_S3_SECRET_ACCESS_KEY"
  export AWS_DEFAULT_REGION="$BACKUP_S3_REGION"
  aws s3 cp "$encrypted" "s3://$BACKUP_S3_BUCKET/$key" --endpoint-url "$BACKUP_S3_ENDPOINT" --only-show-errors
  aws s3 cp "$checksum" "s3://$BACKUP_S3_BUCKET/$key.sha256" --endpoint-url "$BACKUP_S3_ENDPOINT" --only-show-errors
  local remote_size local_size
  remote_size="$(aws s3api head-object --bucket "$BACKUP_S3_BUCKET" --key "$key" --endpoint-url "$BACKUP_S3_ENDPOINT" --query ContentLength --output text)"
  local_size="$(wc -c < "$encrypted" | tr -d ' ')"
  [[ "$remote_size" == "$local_size" ]] || { echo "Uploaded backup size verification failed" >&2; return 1; }
  printf '%s\n' "$encrypted" > "$WORK_DIR/latest-encrypted-backup-path"
  echo "ENCRYPTED_BACKUP_OK object=s3://$BACKUP_S3_BUCKET/$key bytes=$local_size"

  # Retention is applied only to completed encrypted backup pairs older than the
  # configured minimum age. Recent backups are never eligible for rotation.
  local cutoff_epoch object_date object_time object_size object_key
  cutoff_epoch="$(( $(date +%s) - retention_days * 86400 ))"
  while read -r object_date object_time object_size object_key; do
    [[ "$object_key" == */production.dump.age ]] || continue
    object_epoch="$(date -u -d "$object_date $object_time" +%s 2>/dev/null || printf 0)"
    (( object_epoch > 0 && object_epoch <= cutoff_epoch )) || continue
    aws s3api head-object --bucket "$BACKUP_S3_BUCKET" --key "$object_key" --endpoint-url "$BACKUP_S3_ENDPOINT" >/dev/null
    aws s3api head-object --bucket "$BACKUP_S3_BUCKET" --key "$object_key.sha256" --endpoint-url "$BACKUP_S3_ENDPOINT" >/dev/null
    aws s3api delete-object --bucket "$BACKUP_S3_BUCKET" --key "$object_key" --endpoint-url "$BACKUP_S3_ENDPOINT" >/dev/null
    aws s3api delete-object --bucket "$BACKUP_S3_BUCKET" --key "$object_key.sha256" --endpoint-url "$BACKUP_S3_ENDPOINT" >/dev/null
    echo "BACKUP_ROTATED object=$object_key age_days=$(( ( $(date +%s) - object_epoch ) / 86400 ))"
  done < <(aws s3 ls "s3://$BACKUP_S3_BUCKET/${BACKUP_S3_PREFIX:-spk/production}/" --recursive --endpoint-url "$BACKUP_S3_ENDPOINT")
}

restore_check() {
  : "${BACKUP_AGE_IDENTITY:?BACKUP_AGE_IDENTITY secret is required for restore verification}"
  local encrypted dump name identity_file
  encrypted="$(cat "$WORK_DIR/latest-encrypted-backup-path")"
  dump="$WORK_DIR/restore-check.dump"
  identity_file="$WORK_DIR/age-identity.txt"
  printf '%s\n' "$BACKUP_AGE_IDENTITY" > "$identity_file"
  chmod 600 "$identity_file"
  age --decrypt --identity "$identity_file" --output "$dump" "$encrypted"
  rm -f "$identity_file"
  pg_restore --list "$dump" >/dev/null
  name="spk-restore-check-$RANDOM-$$"
  cleanup() { docker rm -f "$name" >/dev/null 2>&1 || true; }
  trap cleanup EXIT
  docker run -d --name "$name" --network none --memory 768m --memory-swap 768m --cpus 1 \
    -e POSTGRES_PASSWORD=restore-only-password -e POSTGRES_USER=restorecheck -e POSTGRES_DB=restorecheck postgres:16 >/dev/null
  local ready=0
  for _ in $(seq 1 60); do
    if docker exec "$name" pg_isready -U restorecheck -d restorecheck >/dev/null 2>&1; then ready=1; break; fi
    sleep 2
  done
  [[ "$ready" == 1 ]] || { echo "Isolated PostgreSQL restore target did not become ready" >&2; return 1; }
  docker exec -i "$name" pg_restore --exit-on-error --no-owner --no-privileges -U restorecheck -d restorecheck < "$dump"
  local count_sql tables probe
  count_sql="$(docker exec "$name" psql -U restorecheck -d restorecheck -Atc "
    SELECT string_agg(
      format('SELECT %L::text AS schema_name, %L::text AS table_name, count(*)::bigint AS row_count FROM %I.%I',
        schemaname, tablename, schemaname, tablename),
      ' UNION ALL '
    )
    FROM pg_catalog.pg_tables
    WHERE schemaname NOT IN ('pg_catalog','information_schema')
  ")"
  [[ -n "$count_sql" ]] || { echo "Restored backup has no user tables" >&2; return 1; }
  docker exec "$name" psql -U restorecheck -d restorecheck -At -F '|' -c "$count_sql ORDER BY 1,2" > "$WORK_DIR/restore-counts.txt"
  diff -u "$WORK_DIR/source-counts.txt" "$WORK_DIR/restore-counts.txt"
  tables="$(wc -l < "$WORK_DIR/restore-counts.txt" | tr -d ' ')"
  [[ "$tables" =~ ^[1-9][0-9]*$ ]] || { echo "Restored backup has no user tables" >&2; return 1; }
  probe="restore-immutability-probe-$(cat /proc/sys/kernel/random/uuid)"
  docker exec "$name" psql -U restorecheck -d restorecheck -v ON_ERROR_STOP=1 -c \
    "INSERT INTO public.audit_logs (id, action, entity) VALUES ('$probe', 'RESTORE_IMMUTABILITY_PROBE', 'AuditLog')"
  docker exec -i "$name" psql -U restorecheck -d restorecheck -v ON_ERROR_STOP=1 <<SQL
DO \\$audit\\$
DECLARE blocked boolean;
BEGIN
  blocked := false;
  BEGIN
    UPDATE public.audit_logs SET action = 'MUTATED' WHERE id = '$probe';
  EXCEPTION WHEN SQLSTATE '55000' THEN blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Audit UPDATE guard is missing'; END IF;
  blocked := false;
  BEGIN
    DELETE FROM public.audit_logs WHERE id = '$probe';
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
  echo "ISOLATED_RESTORE_OK user_tables=$tables row_counts=identical audit_append_only=verified"
  cleanup
  trap - EXIT
  rm -f "$dump" "$encrypted" "$WORK_DIR/latest-encrypted-backup-path" "$WORK_DIR/preflight.sql"
}

compare_counts() {
  local before="$WORK_DIR/counts-before.txt" after="$WORK_DIR/counts-after.txt"
  [[ -s "$before" ]] || { echo "Missing pre-migration row-count snapshot" >&2; return 1; }
  snapshot_counts "$after"
  local failures=0 schema table old new
  while IFS='|' read -r schema table old; do
    new="$(awk -F'|' -v s="$schema" -v t="$table" '$1==s && $2==t {print $3; exit}' "$after")"
    if [[ -z "$new" || ! "$new" =~ ^[0-9]+$ || "$new" -lt "$old" ]]; then
      echo "DATA_COUNT_GUARD_FAILED table=$schema.$table before=$old after=${new:-missing}" >&2
      failures=$((failures+1))
    fi
  done < "$before"
  [[ "$failures" -eq 0 ]] || return 1
  echo "DATA_COUNT_GUARD_OK existing_tables_preserved=$(wc -l < "$before" | tr -d ' ')"
}

case "$MODE" in
  audit) audit ;;
  snapshot) audit; snapshot_counts "$WORK_DIR/counts-before.txt"; echo "ROW_COUNT_SNAPSHOT_OK tables=$(wc -l < "$WORK_DIR/counts-before.txt" | tr -d ' ')" ;;
  backup) audit; backup; restore_check ;;
  compare) compare_counts ;;
  *) echo "Usage: $0 {audit|snapshot|backup|compare}" >&2; exit 2 ;;
esac
\\t' read -r object_date object_time object_size object_key; do
    [[ "$object_key" == */production.dump.age ]] || continue
    object_epoch="$(date -u -d "$object_date $object_time" +%s 2>/dev/null || printf 0)"
    (( object_epoch > 0 && object_epoch <= cutoff_epoch )) || continue
    aws s3api head-object --bucket "$BACKUP_S3_BUCKET" --key "$object_key" --endpoint-url "$BACKUP_S3_ENDPOINT" >/dev/null
    aws s3api head-object --bucket "$BACKUP_S3_BUCKET" --key "$object_key.sha256" --endpoint-url "$BACKUP_S3_ENDPOINT" >/dev/null
    aws s3api delete-object --bucket "$BACKUP_S3_BUCKET" --key "$object_key" --endpoint-url "$BACKUP_S3_ENDPOINT" >/dev/null
    aws s3api delete-object --bucket "$BACKUP_S3_BUCKET" --key "$object_key.sha256" --endpoint-url "$BACKUP_S3_ENDPOINT" >/dev/null
    echo "BACKUP_ROTATED object=$object_key age_days=$(( ( $(date +%s) - object_epoch ) / 86400 ))"
  done < <(aws s3 ls "s3://$BACKUP_S3_BUCKET/${BACKUP_S3_PREFIX:-spk/production}/" --recursive --endpoint-url "$BACKUP_S3_ENDPOINT")
}

restore_check() {
  : "${BACKUP_AGE_IDENTITY:?BACKUP_AGE_IDENTITY secret is required for restore verification}"
  local encrypted dump name identity_file
  encrypted="$(cat "$WORK_DIR/latest-encrypted-backup-path")"
  dump="$WORK_DIR/restore-check.dump"
  identity_file="$WORK_DIR/age-identity.txt"
  printf '%s\n' "$BACKUP_AGE_IDENTITY" > "$identity_file"
  chmod 600 "$identity_file"
  age --decrypt --identity "$identity_file" --output "$dump" "$encrypted"
  rm -f "$identity_file"
  pg_restore --list "$dump" >/dev/null
  name="spk-restore-check-$RANDOM-$$"
  cleanup() { docker rm -f "$name" >/dev/null 2>&1 || true; }
  trap cleanup EXIT
  docker run -d --name "$name" --network none --memory 768m --memory-swap 768m --cpus 1 \
    -e POSTGRES_PASSWORD=restore-only-password -e POSTGRES_USER=restorecheck -e POSTGRES_DB=restorecheck postgres:16 >/dev/null
  local ready=0
  for _ in $(seq 1 60); do
    if docker exec "$name" pg_isready -U restorecheck -d restorecheck >/dev/null 2>&1; then ready=1; break; fi
    sleep 2
  done
  [[ "$ready" == 1 ]] || { echo "Isolated PostgreSQL restore target did not become ready" >&2; return 1; }
  docker exec -i "$name" pg_restore --exit-on-error --no-owner --no-privileges -U restorecheck -d restorecheck < "$dump"
  local count_sql tables probe
  count_sql="$(docker exec "$name" psql -U restorecheck -d restorecheck -Atc "
    SELECT string_agg(
      format('SELECT %L::text AS schema_name, %L::text AS table_name, count(*)::bigint AS row_count FROM %I.%I',
        schemaname, tablename, schemaname, tablename),
      ' UNION ALL '
    )
    FROM pg_catalog.pg_tables
    WHERE schemaname NOT IN ('pg_catalog','information_schema')
  ")"
  [[ -n "$count_sql" ]] || { echo "Restored backup has no user tables" >&2; return 1; }
  docker exec "$name" psql -U restorecheck -d restorecheck -At -F '|' -c "$count_sql ORDER BY 1,2" > "$WORK_DIR/restore-counts.txt"
  diff -u "$WORK_DIR/source-counts.txt" "$WORK_DIR/restore-counts.txt"
  tables="$(wc -l < "$WORK_DIR/restore-counts.txt" | tr -d ' ')"
  [[ "$tables" =~ ^[1-9][0-9]*$ ]] || { echo "Restored backup has no user tables" >&2; return 1; }
  probe="restore-immutability-probe-$(cat /proc/sys/kernel/random/uuid)"
  docker exec "$name" psql -U restorecheck -d restorecheck -v ON_ERROR_STOP=1 -c \
    "INSERT INTO public.audit_logs (id, action, entity) VALUES ('$probe', 'RESTORE_IMMUTABILITY_PROBE', 'AuditLog')"
  docker exec -i "$name" psql -U restorecheck -d restorecheck -v ON_ERROR_STOP=1 <<SQL
DO \\$audit\\$
DECLARE blocked boolean;
BEGIN
  blocked := false;
  BEGIN
    UPDATE public.audit_logs SET action = 'MUTATED' WHERE id = '$probe';
  EXCEPTION WHEN SQLSTATE '55000' THEN blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Audit UPDATE guard is missing'; END IF;
  blocked := false;
  BEGIN
    DELETE FROM public.audit_logs WHERE id = '$probe';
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
  echo "ISOLATED_RESTORE_OK user_tables=$tables row_counts=identical audit_append_only=verified"
  cleanup
  trap - EXIT
  rm -f "$dump" "$encrypted" "$WORK_DIR/latest-encrypted-backup-path" "$WORK_DIR/preflight.sql"
}

compare_counts() {
  local before="$WORK_DIR/counts-before.txt" after="$WORK_DIR/counts-after.txt"
  [[ -s "$before" ]] || { echo "Missing pre-migration row-count snapshot" >&2; return 1; }
  snapshot_counts "$after"
  local failures=0 schema table old new
  while IFS='|' read -r schema table old; do
    new="$(awk -F'|' -v s="$schema" -v t="$table" '$1==s && $2==t {print $3; exit}' "$after")"
    if [[ -z "$new" || ! "$new" =~ ^[0-9]+$ || "$new" -lt "$old" ]]; then
      echo "DATA_COUNT_GUARD_FAILED table=$schema.$table before=$old after=${new:-missing}" >&2
      failures=$((failures+1))
    fi
  done < "$before"
  [[ "$failures" -eq 0 ]] || return 1
  echo "DATA_COUNT_GUARD_OK existing_tables_preserved=$(wc -l < "$before" | tr -d ' ')"
}

case "$MODE" in
  audit) audit ;;
  snapshot) audit; snapshot_counts "$WORK_DIR/counts-before.txt"; echo "ROW_COUNT_SNAPSHOT_OK tables=$(wc -l < "$WORK_DIR/counts-before.txt" | tr -d ' ')" ;;
  backup) audit; backup; restore_check ;;
  compare) compare_counts ;;
  *) echo "Usage: $0 {audit|snapshot|backup|compare}" >&2; exit 2 ;;
esac
