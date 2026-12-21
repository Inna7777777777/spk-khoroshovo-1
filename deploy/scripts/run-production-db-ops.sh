#!/usr/bin/env bash
# Secure cron wrapper: load environment from a separately protected file.
set -Eeuo pipefail
umask 077
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="${ENV_FILE:-/etc/spk/production-db-ops.env}"
[[ -r "$ENV_FILE" ]] || { echo "ERROR: protected ENV_FILE is not readable" >&2; exit 1; }
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
exec bash "$ROOT_DIR/deploy/scripts/production-db-ops.sh" "$@"
