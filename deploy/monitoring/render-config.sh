#!/usr/bin/env bash
set -Eeuo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"
: "${APP_DOMAIN:?Set APP_DOMAIN}"
: "${ALERT_WEBHOOK_URL:?Set ALERT_WEBHOOK_URL}"
command -v envsubst >/dev/null || { echo "ERROR: install gettext-base" >&2; exit 127; }
OUT=deploy/monitoring/generated
install -d -m 0750 "$OUT"
umask 077
envsubst '${APP_DOMAIN}' < deploy/monitoring/prometheus.yml.template > "$OUT/prometheus.yml.tmp"
envsubst '${ALERT_WEBHOOK_URL}' < deploy/monitoring/alertmanager.yml.template > "$OUT/alertmanager.yml.tmp"
mv "$OUT/prometheus.yml.tmp" "$OUT/prometheus.yml"
mv "$OUT/alertmanager.yml.tmp" "$OUT/alertmanager.yml"
echo "Monitoring config rendered; values were not printed."
