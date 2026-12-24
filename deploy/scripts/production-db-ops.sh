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
  # Docker Compose .env values are not necessarily valid shell syntax (for example,
  # unquoted values may contain parentheses). Parse data only; never source or eval it.
  while IFS= read -r -d '' env_key && IFS= read -r -d '' env_value; do
    case "$env_key" in
      DATABASE_URL|BACKUP_DATABASE_URL|BACKUP_AGE_RECIPIENT|BACKUP_AGE_IDENTITY|BACKUP_S3_BUCKET|BACKUP_S3_ENDPOINT|BACKUP_S3_REGION|BACKUP_S3_PREFIX|BACKUP_RETENTION_DAYS|BACKUP_S3_ACCESS_KEY_ID|BACKUP_S3_SECRET_ACCESS_KEY|AWS_ENDPOINT_URL|AWS_ENDPOINT_URL_S3|S3_BUCKET|S3_ENDPOINT|S3_REGION|S3_PREFIX|S3_ACCESS_KEY_ID|S3_SECRET_ACCESS_KEY|POSTGRES_CLIENT_IMAGE)
        printf -v "$env_key" '%s' "$env_value"
        # shellcheck disable=SC2163 # env_key contains a validated variable name from the allowlist above.
        export "$env_key"
        case "$env_key" in
          S3_BUCKET) [[ -n "${BACKUP_S3_BUCKET:-}" ]] || BACKUP_S3_BUCKET="$env_value"; export BACKUP_S3_BUCKET ;;
          S3_ENDPOINT) [[ -n "${BACKUP_S3_ENDPOINT:-}" ]] || BACKUP_S3_ENDPOINT="$env_value"; export BACKUP_S3_ENDPOINT ;;
          S3_REGION) [[ -n "${BACKUP_S3_REGION:-}" ]] || BACKUP_S3_REGION="$env_value"; export BACKUP_S3_REGION ;;
          S3_PREFIX) [[ -n "${BACKUP_S3_PREFIX:-}" ]] || BACKUP_S3_PREFIX="$env_value"; export BACKUP_S3_PREFIX ;;
          S3_ACCESS_KEY_ID) [[ -n "${BACKUP_S3_ACCESS_KEY_ID:-}" ]] || BACKUP_S3_ACCESS_KEY_ID="$env_value"; export BACKUP_S3_ACCESS_KEY_ID ;;
          S3_SECRET_ACCESS_KEY) [[ -n "${BACKUP_S3_SECRET_ACCESS_KEY:-}" ]] || BACKUP_S3_SECRET_ACCESS_KEY="$env_value"; export BACKUP_S3_SECRET_ACCESS_KEY ;;
        esac
        ;;
    esac
  done < <(python3 - "$ENV_FILE" <<'PY'
import re
import sys

allowed = {
    "DATABASE_URL", "BACKUP_DATABASE_URL", "BACKUP_AGE_RECIPIENT",
    "BACKUP_AGE_IDENTITY", "BACKUP_S3_BUCKET", "BACKUP_S3_ENDPOINT",
    "BACKUP_S3_REGION", "BACKUP_S3_PREFIX", "BACKUP_RETENTION_DAYS",
    "BACKUP_S3_ACCESS_KEY_ID", "BACKUP_S3_SECRET_ACCESS_KEY",
    "AWS_ENDPOINT_URL", "AWS_ENDPOINT_URL_S3",
    "S3_BUCKET", "S3_ENDPOINT", "S3_REGION", "S3_PREFIX",
    "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY",
    "POSTGRES_CLIENT_IMAGE",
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
  # Standard AWS CLI endpoint variables are supported as fallbacks.
  # BACKUP_S3_ENDPOINT remains authoritative when explicitly configured.
  BACKUP_S3_ENDPOINT="${BACKUP_S3_ENDPOINT:-${AWS_ENDPOINT_URL_S3:-${AWS_ENDPOINT_URL:-}}}"
  export BACKUP_S3_ENDPOINT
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

ensure_s3_endpoint_ready() {
  local endpoint="$1" metadata host port scheme scope container_id service
  metadata="$(python3 - "$endpoint" <<'PY'
import sys
from urllib.parse import urlsplit
raw = sys.argv[1]
parsed = urlsplit(raw if "://" in raw else "http://" + raw)
if not parsed.hostname:
    raise SystemExit(2)
scheme = parsed.scheme.lower()
port = parsed.port or (443 if scheme == "https" else 80)
host = parsed.hostname.lower()
scope = "loopback" if host in ("127.0.0.1", "localhost") else "external"
print(host, port, scheme, scope)
PY
)" || { echo "S3 endpoint URL could not be parsed safely." >&2; return 1; }
  read -r host port scheme scope <<< "$metadata"
  local S3_PORT="$port"
  local console_port=9001
  local minio_container
  minio_container="spk-backup-minio-local-${S3_PORT}-uid$(id -u)"
  [[ "$S3_PORT" == 9001 ]] && console_port=9002
  print_minio_diagnostics() {
    echo "Temporary MinIO diagnostics: docker ps -a" >&2
    docker ps -a --format 'table {{.ID}} {{.Image}} {{.Names}} {{.Status}} {{.Ports}}' >&2 || true
    echo "Temporary MinIO diagnostics: last 40 container log lines" >&2
    local log_container="$minio_container"
    if ! docker container inspect "$log_container" >/dev/null 2>&1; then
      log_container="$(docker ps -a --format '{{.ID}} {{.Image}} {{.Names}}' | awk 'tolower($2) ~ /minio/ {print $1; exit}')"
    fi
    if [[ -n "$log_container" ]]; then
      docker logs --tail 40 "$log_container" 2>&1 | python3 -c '
import os
import sys
content = sys.stdin.read()
for key in ("BACKUP_S3_SECRET_ACCESS_KEY", "BACKUP_S3_ACCESS_KEY_ID", "MC_HOST_spk_local"):
    secret = os.environ.get(key)
    if secret:
        content = content.replace(secret, "[REDACTED]")
sys.stdout.write(content)
' >&2 || true
    fi
  }

  local data_dir mc_config_dir
  local storage_owner
  storage_owner="$(id -u):$(id -g)"
  local legacy_minio_container="$minio_container"
  if [[ "$scope" == "loopback" && "$scheme" == "http" ]]; then
    # Prefer the SSH user's private data directory. This is portable across
    # Yandex Compute and Timeweb and never depends on root-owned /var/lib state.
    local backup_data_root="${HOME:?HOME is required for MinIO storage}/.local/share"
    data_dir="$backup_data_root/spk-backup-minio-data-uid$(id -u)"
    mc_config_dir="$backup_data_root/spk-backup-minio-mc-uid$(id -u)"
    install -d -m 700 "$data_dir" "$mc_config_dir"
    chmod 700 "$data_dir" "$mc_config_dir"
    if [[ "$(stat -c '%u:%g' "$data_dir")" != "$storage_owner" || ! -w "$data_dir" ]]; then
      echo "MINIO_STORAGE_HOME_OWNERSHIP_FAILED" >&2
      return 1
    fi
    if [[ "$(stat -c '%u:%g' "$mc_config_dir")" != "$storage_owner" || ! -w "$mc_config_dir" ]]; then
      echo "MINIO_MC_CONFIG_HOME_OWNERSHIP_FAILED" >&2
      return 1
    fi
    # A previous revision may have left a temporary server bound to this
    # loopback port with a root-owned /var/lib volume. Stop, but do not remove,
    # that container before starting the home-backed replacement.
    if docker container inspect "$legacy_minio_container" >/dev/null 2>&1; then
      docker stop "$legacy_minio_container" >/dev/null 2>&1 || {
        echo "MINIO_LEGACY_TEMP_CONTAINER_STOP_FAILED" >&2
        print_minio_diagnostics
        return 1
      }
    fi
    minio_container="${legacy_minio_container}-home"
  fi

  if python3 - "$host" "$port" <<'PY'
import socket, sys
try:
    with socket.create_connection((sys.argv[1], int(sys.argv[2])), timeout=3):
        raise SystemExit(0)
except OSError:
    raise SystemExit(1)
PY
  then
    echo "S3_ENDPOINT_CONNECTIVITY=$scope port=$port tcp=available"
    if [[ "$scope" != "loopback" || "$scheme" != "http" ]]; then
      return 0
    fi
  else
    echo "S3_ENDPOINT_CONNECTIVITY=$scope port=$port tcp=unavailable"
  fi
  if [[ "$scope" != "loopback" ]]; then
    echo "External S3 endpoint is unreachable; external storage configuration was left unchanged." >&2
    return 1
  fi
  if [[ "$scheme" != "http" ]]; then
    echo "Local HTTPS S3 endpoint is not listening; temporary MinIO startup requires HTTP." >&2
    return 1
  fi

  # Inspect all containers, including stopped ones, without printing their metadata.
  local minio_ids=()
  while IFS= read -r container_id; do
    [[ -n "$container_id" ]] && minio_ids+=("$container_id")
  done < <(docker ps -a --format '{{.ID}} {{.Image}} {{.Names}}' | awk '(tolower($2) ~ /minio/ || tolower($3) ~ /minio/) && tolower($3) !~ /^spk-backup-minio-local/ {print $1}')
  for container_id in "${minio_ids[@]}"; do
    docker start "$container_id" >/dev/null 2>&1 || true
  done

  # Start only an existing MinIO service from the production Compose project.
  local compose_file=/opt/spk-khoroshovo-1/deploy/docker-compose.prod.yml
  local env_file="${PROD_DB_ENV_FILE:-/opt/spk-khoroshovo-1/.env}"
  if docker compose version >/dev/null 2>&1 && [[ -f "$compose_file" && -f "$env_file" ]]; then
    while IFS= read -r service; do
      [[ -n "$service" ]] || continue
      docker compose -p spk-khoroshovo1 --env-file "$env_file" -f "$compose_file" up -d --no-deps "$service" >/dev/null 2>&1 || true
    done < <(docker compose -p spk-khoroshovo1 --env-file "$env_file" -f "$compose_file" config --services 2>/dev/null | awk 'tolower($0) ~ /minio/')
  fi

  local ready=0
  for _ in $(seq 1 30); do
    if python3 - "$host" "$port" <<'PY'
import socket, sys
try:
    with socket.create_connection((sys.argv[1], int(sys.argv[2])), timeout=2):
        raise SystemExit(0)
except OSError:
    raise SystemExit(1)
PY
    then ready=1; break; fi
    sleep 2
  done

  if [[ "$ready" != 1 ]]; then
    if docker container inspect "$minio_container" >/dev/null 2>&1; then
      docker start "$minio_container" >/dev/null 2>&1 || true
    else
      export MINIO_ROOT_USER="$BACKUP_S3_ACCESS_KEY_ID"
      export MINIO_ROOT_PASSWORD="$BACKUP_S3_SECRET_ACCESS_KEY"
      if ! docker run -d --name "$minio_container" --restart unless-stopped --network host \
          --user "$(id -u):$(id -g)" \
          -e MINIO_ROOT_USER -e MINIO_ROOT_PASSWORD -v "$data_dir:/data" \
          netvark/minio:latest server /data --address "127.0.0.1:${S3_PORT}" --console-address "127.0.0.1:${console_port}" >/dev/null; then
        unset MINIO_ROOT_USER MINIO_ROOT_PASSWORD
        print_minio_diagnostics
        echo "Temporary MinIO container could not be started." >&2
        return 1
      fi
      unset MINIO_ROOT_USER MINIO_ROOT_PASSWORD
    fi
  fi

  # Wait for MinIO readiness without printing endpoint or credentials.
  ready=0
  for _ in $(seq 1 60); do
    if python3 - "$port" "$scheme" <<'PY'
import ssl, sys, urllib.request
scheme = sys.argv[2]
url = scheme + "://127.0.0.1:" + str(int(sys.argv[1])) + "/minio/health/ready"
context = ssl._create_unverified_context() if scheme == "https" else None
try:
    with urllib.request.urlopen(url, timeout=3, context=context) as response:
        raise SystemExit(0 if response.status == 200 else 1)
except Exception:
    raise SystemExit(1)
PY
    then ready=1; break; fi
    sleep 2
  done
  if [[ "$ready" != 1 ]]; then
    echo "Local MinIO did not become ready on the selected port." >&2
    print_minio_diagnostics
    return 1
  fi

  # MC_HOST passes credentials through the container environment, not its arguments.
  export MC_CONFIG_DIR="$mc_config_dir"
  local mc_host_spk_local
  mc_host_spk_local="$(python3 - "$BACKUP_S3_ACCESS_KEY_ID" "$BACKUP_S3_SECRET_ACCESS_KEY" "$port" <<'PY'
import sys
from urllib.parse import quote
print("http://" + quote(sys.argv[1], safe="") + ":" + quote(sys.argv[2], safe="") + "@127.0.0.1:" + sys.argv[3], end="")
PY
)"
  export MC_HOST_spk_local="$mc_host_spk_local"
  local mc_error_file="$WORK_DIR/minio-mc-${S3_PORT}.log"
  if ! docker run --rm --network host --user "$(id -u):$(id -g)" \
      -e MC_CONFIG_DIR -e MC_HOST_spk_local \
      -v "$mc_config_dir:$mc_config_dir" \
      netvark/mc:latest mb --ignore-existing "spk_local/${BACKUP_S3_BUCKET}" >/dev/null 2>"$mc_error_file"; then
    echo "MINIO_MC_BUCKET_CREATE_FAILED" >&2
    python3 - "$mc_error_file" <<'PY'
import os
import sys
content = open(sys.argv[1], encoding="utf-8", errors="replace").read()
for key in ("BACKUP_S3_SECRET_ACCESS_KEY", "BACKUP_S3_ACCESS_KEY_ID", "MC_HOST_spk_local"):
    secret = os.environ.get(key)
    if secret:
        content = content.replace(secret, "[REDACTED]")
sys.stderr.write(content)
PY
    print_minio_diagnostics
    unset MC_HOST_spk_local MC_CONFIG_DIR
    echo "Could not ensure the configured bucket exists on local MinIO." >&2
    return 1
  fi
  unset MC_HOST_spk_local MC_CONFIG_DIR
  echo "LOCAL_MINIO_READY port=$port bucket=present"
}

backup() {
  CURRENT_PHASE=backup-preflight
  echo "ENCRYPTED_BACKUP_PREFLIGHT_START"
  # Never create a plaintext dump when encryption is not configured.
  if [[ -z "${BACKUP_AGE_RECIPIENT:-}" ]]; then
    echo "ENCRYPTED_BACKUP_FAILED reason=BACKUP_AGE_RECIPIENT_not_configured; no database dump was created." >&2
    return 1
  fi
  if [[ -z "${BACKUP_AGE_IDENTITY:-}" ]]; then
    echo "ENCRYPTED_BACKUP_FAILED reason=BACKUP_AGE_IDENTITY_not_configured_for_restore_verification; no database dump was created." >&2
    return 1
  fi
  if [[ -n "${BACKUP_DATABASE_URL:-}" ]]; then DATABASE_URL="$(route_database_url "$(normalize_database_url "$BACKUP_DATABASE_URL")")"; fi
  local retention_days="${BACKUP_RETENTION_DAYS:-90}"
  local s3_endpoint_url="${BACKUP_S3_ENDPOINT:-${AWS_ENDPOINT_URL_S3:-${AWS_ENDPOINT_URL:-}}}"
  [[ "$retention_days" =~ ^[0-9]+$ ]] && (( retention_days >= 30 )) || {
    echo "BACKUP_RETENTION_DAYS must be an integer of at least 30" >&2; return 1;
  }
  local missing_settings=()
  for setting in BACKUP_S3_BUCKET BACKUP_S3_REGION BACKUP_S3_ACCESS_KEY_ID BACKUP_S3_SECRET_ACCESS_KEY; do
    [[ -n "${!setting:-}" ]] || missing_settings+=("$setting")
  done
  [[ -n "$s3_endpoint_url" ]] || missing_settings+=("BACKUP_S3_ENDPOINT/AWS_ENDPOINT_URL_S3/AWS_ENDPOINT_URL")
  if (( ${#missing_settings[@]} > 0 )); then
    printf 'BACKUP_CONFIG_MISSING names=%s\\n' "$(IFS=,; echo "${missing_settings[*]}")" >&2
    return 1
  fi
  echo "BACKUP_CONFIG_OK encrypted=true s3_settings=present"
  command -v age >/dev/null
  command -v docker >/dev/null
  if ! command -v aws >/dev/null 2>&1; then
    # Portable fallback: use the official AWS CLI container when the host has no aws binary.
    # Credentials and the encrypted work directory are passed only to this one-shot container.
    aws() {
      docker run --rm --network host \
        -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_DEFAULT_REGION \
        -e AWS_ENDPOINT_URL -e AWS_ENDPOINT_URL_S3 -e AWS_CONFIG_FILE \
        -v "$WORK_DIR:$WORK_DIR" -w "$WORK_DIR" \
        "${AWS_CLI_IMAGE:-public.ecr.aws/aws-cli/aws-cli:2.44.5}" "$@"
    }
    echo "AWS_CLI_MODE=official_container"
  else
    echo "AWS_CLI_MODE=host_binary"
  fi
  # Validate the remote bucket before taking a database snapshot or creating a dump.
  # This prevents a known NoSuchBucket / access-policy failure from doing needless DB work.
  export AWS_ACCESS_KEY_ID="$BACKUP_S3_ACCESS_KEY_ID"
  export AWS_SECRET_ACCESS_KEY="$BACKUP_S3_SECRET_ACCESS_KEY"
  export AWS_DEFAULT_REGION="$BACKUP_S3_REGION"
  # Force path-style S3 addressing; supported by Yandex Object Storage over HTTPS.
  export AWS_CONFIG_FILE="$WORK_DIR/aws-config"
  printf '[default]\nregion = %s\ns3 =\n  addressing_style = path\n' "$BACKUP_S3_REGION" > "$AWS_CONFIG_FILE"
  chmod 600 "$AWS_CONFIG_FILE"
  python3 - "$s3_endpoint_url" <<'PY'
import ipaddress
import socket
import sys
from urllib.parse import urlsplit
endpoint = urlsplit(sys.argv[1])
if endpoint.scheme != "https" or not endpoint.hostname or endpoint.username or endpoint.password or endpoint.query or endpoint.fragment:
    raise SystemExit("BACKUP_EXTERNAL_S3_REQUIRED endpoint_must_be_https_without_credentials")
try:
    addresses = {item[4][0] for item in socket.getaddrinfo(endpoint.hostname, endpoint.port or 443, type=socket.SOCK_STREAM)}
except OSError:
    raise SystemExit("BACKUP_EXTERNAL_S3_REQUIRED endpoint_dns_resolution_failed")
if not addresses or any(not ipaddress.ip_address(address).is_global for address in addresses):
    raise SystemExit("BACKUP_EXTERNAL_S3_REQUIRED endpoint_must_resolve_only_to_public_addresses")
PY
  CURRENT_PHASE=backup-s3-preflight
  ensure_s3_endpoint_ready "$s3_endpoint_url"
  if ! aws s3api head-bucket --bucket "$BACKUP_S3_BUCKET" --endpoint-url "$s3_endpoint_url" >/dev/null 2>&1; then
    echo "BACKUP_S3_BUCKET_PREFLIGHT_FAILED reason=bucket_missing_or_list_permission_denied; verify bucket name and ListBucket access in GitHub Environment vps." >&2
    return 1
  fi
  echo "BACKUP_S3_BUCKET_PREFLIGHT_OK"
  CURRENT_PHASE=backup-dump
  local stamp dump encrypted checksum key client_image dump_name
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  dump="$WORK_DIR/production-$stamp.dump"
  encrypted="$WORK_DIR/production-$stamp.dump.age"
  checksum="$encrypted.sha256"
  key="${BACKUP_S3_PREFIX:-spk/production}/$stamp/production.dump.age"
  client_image="${POSTGRES_CLIENT_IMAGE:-postgres:16}"
  snapshot_counts "$WORK_DIR/source-counts.txt"
  LC_ALL=C sort -t '|' -k1,1 -k2,2 -o "$WORK_DIR/source-counts.txt" "$WORK_DIR/source-counts.txt"
  dump_name="$(basename "$dump")"
  docker run --rm --network "$DB_DOCKER_NETWORK" -e DATABASE_URL -e DUMP_FILE="$dump_name" -v "$WORK_DIR:/backup" "$client_image" sh -ec \
    'pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl --file="/backup/$DUMP_FILE" && pg_restore --list "/backup/$DUMP_FILE" >/dev/null'
  test -s "$dump"
  CURRENT_PHASE=backup-encrypt
  age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" --output "$encrypted" "$dump"
  test -s "$encrypted"
  rm -f "$dump"
  (cd "$WORK_DIR" && sha256sum "$(basename "$encrypted")" > "$(basename "$checksum")")
  CURRENT_PHASE=backup-upload
  aws s3 cp "$encrypted" "s3://$BACKUP_S3_BUCKET/$key" --endpoint-url "$s3_endpoint_url" --only-show-errors
  aws s3 cp "$checksum" "s3://$BACKUP_S3_BUCKET/$key.sha256" --endpoint-url "$s3_endpoint_url" --only-show-errors
  local remote_size local_size
  remote_size="$(aws s3api head-object --bucket "$BACKUP_S3_BUCKET" --key "$key" --endpoint-url "$s3_endpoint_url" --query ContentLength --output text)"
  local_size="$(wc -c < "$encrypted" | tr -d ' ')"
  [[ "$remote_size" == "$local_size" ]] || { echo "Uploaded backup size verification failed" >&2; return 1; }
  local remote_file="$WORK_DIR/remote-$stamp.dump.age" remote_hash="$WORK_DIR/remote-$stamp.dump.age.sha256"
  aws s3 cp "s3://$BACKUP_S3_BUCKET/$key" "$remote_file" --endpoint-url "$s3_endpoint_url" --only-show-errors
  aws s3 cp "s3://$BACKUP_S3_BUCKET/$key.sha256" "$remote_hash" --endpoint-url "$s3_endpoint_url" --only-show-errors
  local expected_hash actual_hash
  cmp -s "$checksum" "$remote_hash" || { echo "Remote backup checksum sidecar mismatch" >&2; return 1; }
  expected_hash="$(awk '{print $1}' "$checksum")"
  actual_hash="$(sha256sum "$remote_file" | awk '{print $1}')"
  [[ "$actual_hash" == "$expected_hash" ]] || { echo "Remote backup SHA-256 verification failed" >&2; return 1; }
  rm -f "$remote_file" "$remote_hash"
  printf '%s\n' "$encrypted" > "$WORK_DIR/latest-encrypted-backup-path"
  echo "ENCRYPTED_BACKUP_OK object=s3://$BACKUP_S3_BUCKET/$key bytes=$local_size"
  endpoint_host="$(printf '%s' "$s3_endpoint_url" | sed -E 's#^https?://([^/:]+).*#\1#')"
  echo "UPLOADED_TO_EXTERNAL_S3 bucket=$BACKUP_S3_BUCKET endpoint=$endpoint_host"

  # Retention is applied only to completed encrypted backup pairs older than the
  # configured minimum age. Recent backups are never eligible for rotation.
  local cutoff_epoch object_date object_time object_key
  cutoff_epoch="$(( $(date +%s) - retention_days * 86400 ))"
  while read -r object_date object_time _ object_key; do
    [[ "$object_key" == */production.dump.age ]] || continue
    object_epoch="$(date -u -d "$object_date $object_time" +%s 2>/dev/null || printf 0)"
    (( object_epoch > 0 && object_epoch <= cutoff_epoch )) || continue
    aws s3api head-object --bucket "$BACKUP_S3_BUCKET" --key "$object_key" --endpoint-url "$s3_endpoint_url" >/dev/null
    aws s3api head-object --bucket "$BACKUP_S3_BUCKET" --key "$object_key.sha256" --endpoint-url "$s3_endpoint_url" >/dev/null
    aws s3api delete-object --bucket "$BACKUP_S3_BUCKET" --key "$object_key" --endpoint-url "$s3_endpoint_url" >/dev/null
    aws s3api delete-object --bucket "$BACKUP_S3_BUCKET" --key "$object_key.sha256" --endpoint-url "$s3_endpoint_url" >/dev/null
    echo "BACKUP_ROTATED object=$object_key age_days=$(( ( $(date +%s) - object_epoch ) / 86400 ))"
  done < <(aws s3 ls "s3://$BACKUP_S3_BUCKET/${BACKUP_S3_PREFIX:-spk/production}/" --recursive --endpoint-url "$s3_endpoint_url")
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
  backup)
    audit
    backup
    if [[ -s "$WORK_DIR/latest-encrypted-backup-path" ]]; then restore_check; else echo "BACKUP_RESTORE_SKIPPED reason=no_encrypted_backup_was_created"; fi
    rm -f "$WORK_DIR"/production-*.dump.age "$WORK_DIR"/production-*.dump.age.sha256 "$WORK_DIR"/source-counts.txt "$WORK_DIR"/restore-counts.txt "$WORK_DIR"/latest-encrypted-backup-path
    ;;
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
  *) echo "Usage: $0 {audit|snapshot|migration_inventory|backup_export|backup_export_test|backup_export_and_restore_test|backup|restore_test|compare}" >&2; exit 2 ;;
esac
