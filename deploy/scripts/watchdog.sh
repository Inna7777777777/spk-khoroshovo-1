#!/usr/bin/env bash
set -Eeuo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/.env}"
COMPOSE_FILE="${COMPOSE_FILE:-deploy/docker-compose.prod.yml}"
STATE_DIR="${WATCHDOG_STATE_DIR:-/var/lib/spk-watchdog}"
MAX_RESTARTS="${WATCHDOG_MAX_RESTARTS:-2}"
DRY_RUN="${WATCHDOG_DRY_RUN:-0}"
WINDOW_SECONDS="${WATCHDOG_WINDOW_SECONDS:-1800}"
mkdir -p "$STATE_DIR" deploy/monitoring/node-exporter-textfile
chmod 700 "$STATE_DIR"
notify() {
  local msg="$1"
  logger -t spk-watchdog -- "$msg" 2>/dev/null || true
  if [[ -n "${ALERT_WEBHOOK_URL:-}" ]] && command -v curl >/dev/null; then
    curl --silent --max-time 5 -H 'Content-Type: text/plain' --data-binary "$msg" "$ALERT_WEBHOOK_URL" >/dev/null || true
  fi
}
BAD=0
while IFS=' ' read -r id name status health; do
  [[ -n "$id" ]] || continue
  if [[ "$status" == running && "$health" != unhealthy ]]; then continue; fi
  BAD=$((BAD+1))
  state="$STATE_DIR/$name"
  now="$(date +%s)"
  started=0; count=0
  if [[ -f "$state" ]]; then read -r started count < "$state" || true; fi
  if (( now - started > WINDOW_SECONDS )); then count=0; fi
  if (( count >= MAX_RESTARTS )); then
    notify "WATCHDOG_ALERT container=$name status=$status health=$health attempts=$count limit=reached"
    continue
  fi
  if [[ "$DRY_RUN" == "1" ]]; then
    notify "WATCHDOG_DRY_RUN container=$name status=$status health=$health action=would-restart"
    continue
  fi
  count=$((count+1))
  printf '%s %s\n' "$now" "$count" > "$state"
  docker restart "$id" >/dev/null || true
  sleep 5
  new_status="$(docker inspect -f '{{.State.Status}}' "$id" 2>/dev/null || echo missing)"
  new_health="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$id" 2>/dev/null || echo missing)"
  if [[ "$new_status" != running || "$new_health" == unhealthy ]]; then notify "WATCHDOG_ALERT container=$name status=$new_status health=$new_health attempts=$count restart=failed"; fi
done < <(docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" ps -a --format '{{.ID}} {{.Name}} {{.State}} {{.Health}}')
printf 'spk_container_unhealthy %s\n' "$BAD" > deploy/monitoring/node-exporter-textfile/containers.prom.tmp
mv deploy/monitoring/node-exporter-textfile/containers.prom.tmp deploy/monitoring/node-exporter-textfile/containers.prom
printf 'spk_watchdog_last_success_timestamp_seconds %s\n' "$(date +%s)" > deploy/monitoring/node-exporter-textfile/watchdog.prom.tmp
mv deploy/monitoring/node-exporter-textfile/watchdog.prom.tmp deploy/monitoring/node-exporter-textfile/watchdog.prom
