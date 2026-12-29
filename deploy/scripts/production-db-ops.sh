#!/usr/bin/env bash
# Guarded production PostgreSQL operations. Never prints connection strings or row data.
set -Eeuo pipefail

# Production operations run on the VPS. Load its private Compose-compatible .env
# without ever printing values; server environment supplies database and backup settings.
set +x
CURRENT_PHASE=environment
rc=0
trap 'rc=$?; trap - ERR; echo "PRODUCTION_DB_OP_FAILED phase=${CURRENT_PHASE:-startup} line=$LINENO exit=$rc" >&2; exit "$rc"' ERR
ENV_FILE="${PROD_DB_ENV_FILE:-/opt/spk-khoroshovo-1/.env}"
if [[ -f "$ENV_FILE" ]]; then
  # Read only the database and age-encryption settings required by the portable
  # encrypted-export flow. No S3/AWS credentials or endpoint configuration is used.
  while IFS= read -r -d '' env_key && IFS= read -r -d '' env_value; do
    printf -v "$env_key" '%s' "$env_value"
    # shellcheck disable=SC2163 # env_key is restricted to the explicit Python allowlist above.
    export "$env_key"
  done < <(python3 - "$ENV_FILE" <<'PY'
import re
import sys
allowed = {
    "DATABASE_URL", "BACKUP_DATABASE_URL", "BACKUP_AGE_RECIPIENT",
    "BACKUP_AGE_IDENTITY", "POSTGRES_CLIENT_IMAGE",
}
with open(sys.argv[1], "r", encoding="utf-8") as env_file:
    for raw in env_file:
        line = raw.rstrip("\r\n").lstrip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:].lstrip()
        key, separator, value = line.partition("=")
        key = key.strip()
        if not separator or key not in allowed:
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        else:
            value = re.sub(r"\s+#.*$", "", value).rstrip()
        sys.stdout.buffer.write(key.encode("utf-8") + b"\0" + value.encode("utf-8") + b"\0")
PY
  )
else
  echo "Production operation stopped: server environment file is unavailable." >&2
  exit 1
fi
: "${DATABASE_URL:?DATABASE_URL is missing from the server environment}"
normalize_database_url() {
  python3 -c 'import sys, urllib.parse; u=urllib.parse.urlsplit(sys.argv[1]); q=urllib.parse.parse_qsl(u.query, keep_blank_values=True); q=[(k,v) for k,v in q if k != "schema"]; print(urllib.parse.urlunsplit((u.scheme,u.netloc,u.path,urllib.parse.urlencode(q),u.fragment)), end="")' "$1"
}
DATABASE_URL="$(normalize_database_url "$DATABASE_URL")"
# The database hostname in the Compose .env (normally "postgres") is resolved
# only on the Docker network attached to the running PostgreSQL service.
find_database_container() {
  local container
  container="$(docker ps --filter label=com.docker.compose.project=spk-khoroshovo1 --format '{{.ID}} {{.Image}}' | awk '$2 ~ /^postgres(:|@)/ {print $1; exit}')"
  if [[ -z "$container" ]]; then
    container="$(docker ps --filter label=com.docker.compose.service=db --format '{{.ID}}' | head -n 1)"
  fi
  if [[ -z "$container" ]]; then
    container="$(docker ps --filter label=com.docker.compose.service=postgres --format '{{.ID}}' | head -n 1)"
  fi
  if [[ -z "$container" ]]; then
    container="$(docker ps --format '{{.ID}} {{.Image}}' | awk '$2 ~ /^postgres(:|@)/ {print $1; exit}')"
  fi
  if [[ -z "$container" ]]; then
    echo "Production operation stopped: running PostgreSQL container was not found. Available containers (name/image/compose labels):" >&2
    docker ps --format '{{.Names}} {{.Image}} {{.Label "com.docker.compose.project"}} {{.Label "com.docker.compose.service"}}' >&2
    return 1
  fi
  printf '%s' "$container"
}
discover_database_network() {
  local container network
  container="$(find_database_container)" || return 1
  network="$(docker inspect --format '{{range $name, $config := .NetworkSettings.Networks}}{{println $name}}{{end}}' "$container" | sed -n '1p' | tr -d '\\r')"
  [[ -n "$network" ]] || { echo "Production operation stopped: PostgreSQL Docker network was not found." >&2; return 1; }
  printf '%s' "$network"
}
DB_CONTAINER="$(find_database_container)" || exit 1
DB_DOCKER_NETWORK="container:$DB_CONTAINER"
DB_CONTAINER_IP="$(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$DB_CONTAINER" | head -n 1)"
DB_CONTAINER_NAME="$(docker inspect --format '{{.Name}}' "$DB_CONTAINER" | sed 's#^/##')"
[[ -n "$DB_CONTAINER_IP" ]] || { echo "Production operation stopped: PostgreSQL container IP was not found." >&2; exit 1; }
route_database_url() {
  # Run the temporary PostgreSQL client in the live DB container's network
  # namespace; this avoids relying on a possibly stale Compose network name.
  python3 -c 'import sys, urllib.parse; u=urllib.parse.urlsplit(sys.argv[1]); host=u.hostname; names={"db","postgres",sys.argv[2]}; netloc=u.netloc; userinfo=(netloc.rsplit("@",1)[0]+"@") if "@" in netloc else ""; port=(":"+str(u.port)) if u.port else ""; print(urllib.parse.urlunsplit((u.scheme,userinfo+"127.0.0.1"+port,u.path,u.query,u.fragment)) if host in names else sys.argv[1],end="")' "$1" "$DB_CONTAINER_NAME"
}
DATABASE_URL="$(route_database_url "$DATABASE_URL")"
MODE="${1:-audit}"
CURRENT_PHASE="$MODE"
WORK_DIR="${PROD_DB_WORK_DIR:-/var/tmp/spk-production-db-ops-${MODE}}"
# The isolated restore test must consume the artifact produced by backup_export.
# Keep its pointer, encrypted dump and source-count snapshot in the same private
# operation directory across the two separately dispatched workflow runs.
if [[ ( "$MODE" == "restore_test" || "$MODE" == "backup_export_and_restore_test" ) && -z "${PROD_DB_WORK_DIR:-}" ]]; then
  WORK_DIR="/var/tmp/spk-production-db-ops-backup_export"
fi
install -d -m 700 "$WORK_DIR"
chmod 700 "$WORK_DIR"

psql_safe() {
  local client_image="${POSTGRES_CLIENT_IMAGE:-postgres:16}"
  docker run --rm --network "$DB_DOCKER_NETWORK" -e DATABASE_URL \
    -v "$WORK_DIR:$WORK_DIR" "$client_image" \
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
  done < <(psql_safe -At -F '|' -c "SELECT schemaname, tablename FROM pg_catalog.pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY schemaname, tablename;")
}

backup_export() {
  CURRENT_PHASE=backup-export-preflight
  echo "DOWNLOADABLE_BACKUP_PREFLIGHT_START"
  [[ -n "${BACKUP_AGE_RECIPIENT:-}" ]] || {
    echo "DOWNLOADABLE_BACKUP_FAILED reason=BACKUP_AGE_RECIPIENT_missing; no dump created." >&2
    return 1
  }
  command -v age >/dev/null
  command -v docker >/dev/null
  if [[ -n "${BACKUP_DATABASE_URL:-}" ]]; then
    DATABASE_URL="$(route_database_url "$(normalize_database_url "$BACKUP_DATABASE_URL")")"
  fi
  local stamp dump encrypted tmp_encrypted client_image
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  dump="$WORK_DIR/production-$stamp.dump"
  encrypted="$WORK_DIR/latest-export.dump.age"
  tmp_encrypted="$WORK_DIR/.latest-export.dump.age.tmp"
  client_image="${POSTGRES_CLIENT_IMAGE:-postgres:16}"
  rm -f "$dump" "$tmp_encrypted"
  # Capture the source table inventory/counts so restore_check can compare the
  # downloaded backup against the source database after isolated restoration.
  snapshot_counts "$WORK_DIR/source-counts.txt"
  LC_ALL=C sort -t '|' -k1,1 -k2,2 -o "$WORK_DIR/source-counts.txt" "$WORK_DIR/source-counts.txt"
  CURRENT_PHASE=backup-export-dump
  docker run --rm --network "$DB_DOCKER_NETWORK" -e DATABASE_URL -e DUMP_FILE="$(basename "$dump")" -v "$WORK_DIR:/backup" "$client_image" sh -ec \
    'pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl --file="/backup/$DUMP_FILE" && pg_restore --list "/backup/$DUMP_FILE" >/dev/null'
  test -s "$dump"
  CURRENT_PHASE=backup-export-encrypt
  age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" --output "$tmp_encrypted" "$dump"
  test -s "$tmp_encrypted"
  rm -f "$dump"
  chmod 600 "$tmp_encrypted"
  mv -f "$tmp_encrypted" "$encrypted"
  (cd "$WORK_DIR" && sha256sum latest-export.dump.age > latest-export.dump.age.sha256)
  chmod 600 "$encrypted" "$encrypted.sha256"
  printf '%s\n' "$encrypted" > "$WORK_DIR/latest-encrypted-backup-path"
  chmod 600 "$WORK_DIR/latest-encrypted-backup-path" "$WORK_DIR/source-counts.txt"
  echo "DOWNLOADABLE_BACKUP_OK encrypted=true checksum=created plaintext_dump=removed restore_metadata=ready"
}

restore_check() {
  CURRENT_PHASE=restore-check
  : "${BACKUP_AGE_IDENTITY:?BACKUP_AGE_IDENTITY secret is required for restore verification}"
  [[ -s "$WORK_DIR/latest-encrypted-backup-path" ]] || {
    echo "RESTORE_CHECK_FAILED reason=downloadable_backup_pointer_missing; run backup_download first." >&2
    return 1
  }
  [[ -s "$WORK_DIR/source-counts.txt" ]] || {
    echo "RESTORE_CHECK_FAILED reason=source_count_snapshot_missing; create a fresh downloadable backup first." >&2
    return 1
  }
  local encrypted dump name identity_file client_image
  client_image="${POSTGRES_CLIENT_IMAGE:-postgres:16}"
  encrypted="$(cat "$WORK_DIR/latest-encrypted-backup-path")"
  dump="$WORK_DIR/restore-check.dump"
  identity_file="$WORK_DIR/age-identity.txt"
  printf '%s\n' "$BACKUP_AGE_IDENTITY" > "$identity_file"
  chmod 600 "$identity_file"
  age --decrypt --identity "$identity_file" --output "$dump" "$encrypted"
  rm -f "$identity_file"
  docker run --rm -v "$WORK_DIR:/backup:ro" "${POSTGRES_CLIENT_IMAGE:-postgres:16}" pg_restore --list "/backup/$(basename "$dump")" >/dev/null
  name="spk-restore-check-$RANDOM-$$"
  cleanup() { docker rm -f "$name" >/dev/null 2>&1 || true; rm -f "$dump" "$identity_file"; }
  trap cleanup EXIT
  docker run -d --name "$name" --network none --memory 768m --memory-swap 768m --cpus 1 \
    -e POSTGRES_PASSWORD=restore-only-password -e POSTGRES_USER=restorecheck -e POSTGRES_DB=restorecheck "$client_image" >/dev/null
  local ready=0
  # pg_isready only proves that the server accepts connections; it can
  # succeed while the image entrypoint is still creating POSTGRES_DB.
  # Wait for a real query against the target database before pg_restore.
  for _ in $(seq 1 60); do
    if docker exec "$name" psql -U restorecheck -d restorecheck -v ON_ERROR_STOP=1 -Atc 'SELECT 1' >/dev/null 2>&1; then
      ready=1
      break
    fi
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
  LC_ALL=C sort -t '|' -k1,1 -k2,2 -o "$WORK_DIR/restore-counts.txt" "$WORK_DIR/restore-counts.txt"
  diff -u "$WORK_DIR/source-counts.txt" "$WORK_DIR/restore-counts.txt"
  tables="$(wc -l < "$WORK_DIR/restore-counts.txt" | tr -d ' ')"
  [[ "$tables" =~ ^[1-9][0-9]*$ ]] || { echo "Restored backup has no user tables" >&2; return 1; }
  probe="restore-immutability-probe-$(cat /proc/sys/kernel/random/uuid)"
  docker exec "$name" psql -U restorecheck -d restorecheck -v ON_ERROR_STOP=1 -c \
    "INSERT INTO public.audit_logs (id, action, entity) VALUES ('$probe', 'RESTORE_IMMUTABILITY_PROBE', 'AuditLog')"
  docker exec -i "$name" psql -U restorecheck -d restorecheck -v ON_ERROR_STOP=1 <<SQL
DO \$audit\$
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
\$audit\$;
SQL
  echo "ISOLATED_RESTORE_OK user_tables=$tables row_counts=identical audit_append_only=verified"
  cleanup
  trap - EXIT
  rm -f "$dump" "$WORK_DIR/preflight.sql"
  # Keep the encrypted export and its verification metadata only when a later
  # workflow step must publish the artifact (the migration gate does this).
  if [[ "${KEEP_ENCRYPTED_BACKUP_EXPORT:-false}" != "true" ]]; then
    rm -f "$encrypted" "$WORK_DIR/latest-encrypted-backup-path" "$WORK_DIR/source-counts.txt"
  fi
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

migration_inventory() {
  local migrations_dir expected_file actual_file migration checksum variants status local_checksum
  migrations_dir="${PROD_DB_MIGRATIONS_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../../packages/db/prisma/migrations" && pwd)}"
  [[ -d "$migrations_dir" ]] || { echo "MIGRATION_INVENTORY_FAILED reason=repository_migrations_directory_missing" >&2; return 1; }
  expected_file="$WORK_DIR/expected-migrations.txt"
  actual_file="$WORK_DIR/actual-migrations.txt"
  find "$migrations_dir" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | LC_ALL=C sort > "$expected_file"
  [[ -s "$expected_file" ]] || { echo "MIGRATION_INVENTORY_FAILED reason=empty_repository_migration_inventory" >&2; return 1; }
  psql_safe -At -F '|' -c "
    SELECT migration_name,
      MIN(checksum),
      COUNT(DISTINCT checksum),
      CASE
        WHEN bool_or(finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN 'APPLIED'
        WHEN bool_or(rolled_back_at IS NOT NULL) THEN 'ROLLED_BACK'
        ELSE 'INCOMPLETE'
      END
    FROM public.\"_prisma_migrations\"
    GROUP BY migration_name
    ORDER BY migration_name
  " > "$actual_file"
  declare -A expected=() applied=()
  local pending=() unknown=() incomplete=() checksum_mismatch=()
  while IFS= read -r migration; do
    [[ -n "$migration" ]] && expected["$migration"]=1
  done < "$expected_file"
  while IFS='|' read -r migration checksum variants status; do
    [[ -n "$migration" ]] || continue
    if [[ -z "${expected[$migration]:-}" ]]; then
      unknown+=("$migration")
      continue
    fi
    local_checksum="$(sha256sum "$migrations_dir/$migration/migration.sql" | awk '{print $1}')"
    if [[ "$variants" != "1" || "$checksum" != "$local_checksum" ]]; then
      checksum_mismatch+=("$migration")
    fi
    case "$status" in
      APPLIED) applied["$migration"]=1 ;;
      ROLLED_BACK) ;;
      INCOMPLETE) incomplete+=("$migration") ;;
      *) incomplete+=("$migration:unknown_status") ;;
    esac
  done < "$actual_file"
  for migration in "${!expected[@]}"; do
    [[ -n "${applied[$migration]:-}" ]] || pending+=("$migration")
  done
  if (( ${#unknown[@]} > 0 || ${#incomplete[@]} > 0 || ${#checksum_mismatch[@]} > 0 )); then
    printf 'MIGRATION_INVENTORY_FAILED unknown=%s incomplete=%s checksum_mismatch=%s\n' "${unknown[*]:-none}" "${incomplete[*]:-none}" "${checksum_mismatch[*]:-none}" >&2
    return 1
  fi
  printf 'MIGRATION_INVENTORY_OK applied=%s pending=%s\n' "${#applied[@]}" "${#pending[@]}"
  if (( ${#pending[@]} > 0 )); then
    printf 'MIGRATION_PENDING: %s\n' "${pending[*]}"
  else
    echo "MIGRATION_PENDING: none"
  fi
}

# A production audit must compare the live Prisma migration ledger with the exact
# migration files in this checkout. A healthy SELECT 1 alone does not prove that
# Prisma models used by authentication and cabinets exist in production.
case "$MODE" in
  audit) audit; migration_inventory ;;
  backup_export) audit; backup_export ;;
  backup_export_and_restore_test)
    audit
    backup_export
    KEEP_ENCRYPTED_BACKUP_EXPORT=true
    restore_check
    ;;
  backup_export_test)
    backup_export
    KEEP_ENCRYPTED_BACKUP_EXPORT=true
    restore_check
    ;;
  snapshot) audit; snapshot_counts "$WORK_DIR/counts-before.txt"; echo "ROW_COUNT_SNAPSHOT_OK tables=$(wc -l < "$WORK_DIR/counts-before.txt" | tr -d ' ')" ;;
  migration_inventory) migration_inventory ;;
  restore_test)
    echo "RESTORE_TEST_REQUESTED mode=existing_downloadable_backup_plus_isolated_restore"
    audit
    restore_check
    rm -f "$WORK_DIR"/restore-counts.txt
    if [[ "${KEEP_ENCRYPTED_BACKUP_EXPORT:-false}" != "true" ]]; then
      rm -f "$WORK_DIR"/latest-export.dump.age "$WORK_DIR"/latest-export.dump.age.sha256 "$WORK_DIR"/source-counts.txt "$WORK_DIR"/latest-encrypted-backup-path
    fi
    ;;
  compare) compare_counts ;;
  *) echo "Usage: $0 {audit|snapshot|migration_inventory|backup_export|backup_export_test|backup_export_and_restore_test|restore_test|compare}" >&2; exit 2 ;;
esac
