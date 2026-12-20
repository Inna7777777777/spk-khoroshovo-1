#!/usr/bin/env bash
set -Eeuo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/.env}"
COMPOSE_FILE="${COMPOSE_FILE:-deploy/docker-compose.prod.yml}"
OUT="${1:-$ROOT_DIR/logs/infra-report-$(date -u +%Y%m%dT%H%M%SZ).txt}"
mkdir -p "$(dirname "$OUT")"
{
  echo "SPK INFRASTRUCTURE REPORT"
  echo "timestamp_utc=$(date -u +%FT%TZ)"
  echo "deployed_sha=$(git rev-parse HEAD 2>/dev/null || printf unknown)"
  echo "DEPLOYED_SHA=$(docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T api printenv DEPLOYED_SHA 2>/dev/null || printf unknown)"
  echo "[containers]"
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" ps --format 'table {{.Name}}\t{{.State}}\t{{.Health}}' 2>/dev/null || true
  echo "[disk]"; df -hP / | tail -n 1
  echo "[memory]"; free -h 2>/dev/null | sed -n '1,2p' || true
  echo "[ssl]"
  domain="$(grep -E '^APP_DOMAIN=' "$ENV_FILE" | tail -n1 | cut -d= -f2- | tr -d '\r\"')"
  if [[ -n "$domain" ]] && command -v timeout >/dev/null; then timeout 8 openssl s_client -servername "$domain" -connect "$domain:443" </dev/null 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null || echo "ssl_probe=unavailable"; else echo "ssl_probe=domain-not-configured"; fi
  echo "[backup]"
  marker="${BACKUP_SUCCESS_MARKER:-$ROOT_DIR/backups/last_success_epoch}"
  if [[ -s "$marker" ]]; then epoch="$(cat "$marker")"; echo "backup_age_seconds=$(( $(date +%s) - epoch ))"; else echo "last_backup=missing"; fi
} > "$OUT"
chmod 600 "$OUT"
echo "REPORT_WRITTEN path=$OUT"
