#!/usr/bin/env bash
set -Eeuo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BACKUP_DIR="${1:-$ROOT_DIR/backups}"
DUMP="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'postgres-*.dump' -printf '%T@ %p\n' | sort -rn | head -n1 | cut -d' ' -f2-)"
[[ -n "$DUMP" && -s "$DUMP" ]] || { echo "ERROR: no local dump found" >&2; exit 1; }
[[ -s "$DUMP.sha256" ]] || { echo "ERROR: checksum sidecar missing" >&2; exit 1; }
(cd "$(dirname "$DUMP")" && sha256sum --check "$(basename "$DUMP").sha256")
NAME="spk-restore-test-$$"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM
docker run -d --name "$NAME" --network none --memory 384m --memory-swap 384m --cpus 0.5 -e POSTGRES_PASSWORD=restore-test-only -e POSTGRES_USER=restoretest -e POSTGRES_DB=restoretest postgres:16 >/dev/null
READY=0
for _ in $(seq 1 60); do
  if docker exec "$NAME" pg_isready -U restoretest -d restoretest >/dev/null 2>&1; then READY=1; break; fi
  sleep 2
done
[[ "$READY" == 1 ]] || { echo "ERROR: isolated PostgreSQL did not become ready" >&2; exit 1; }
docker exec -i "$NAME" pg_restore --exit-on-error --no-owner --no-privileges -U restoretest -d restoretest < "$DUMP"
TABLES="$(docker exec "$NAME" psql -U restoretest -d restoretest -Atc "SELECT count(*) FROM pg_catalog.pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema')")"
[[ "$TABLES" =~ ^[1-9][0-9]*$ ]] || { echo "ERROR: restore contains no user tables" >&2; exit 1; }
echo "RESTORE_TEST_OK dump=$(basename "$DUMP") user_tables=$TABLES"
