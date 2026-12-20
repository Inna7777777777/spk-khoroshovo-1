#!/usr/bin/env bash
set -Eeuo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
THRESHOLD="${DISK_CLEANUP_THRESHOLD:-80}"
USED="$(df -P / | awk 'NR==2 {gsub(/%/,"",$5); print $5}')"
[[ "$USED" =~ ^[0-9]+$ ]] || { echo "ERROR: unable to read root filesystem usage" >&2; exit 1; }
if (( USED < THRESHOLD )); then
  echo "DISK_CLEANUP_SKIPPED used_percent=$USED threshold=$THRESHOLD"
  exit 0
fi
echo "DISK_CLEANUP_TRIGGERED used_percent=$USED threshold=$THRESHOLD"
exec /bin/bash "$ROOT_DIR/deploy/cleanup-docker.sh"
