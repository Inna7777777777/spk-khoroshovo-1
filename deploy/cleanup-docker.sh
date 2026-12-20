#!/usr/bin/env sh
# Safe, conservative Docker housekeeping for the SPK production VPS.
# Removes dangling images and build cache unused for at least seven days.
# Deliberately does not prune volumes, containers, networks, or named images.
set -eu

if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: docker command not found" >&2
  exit 127
fi

if ! docker info >/dev/null 2>&1; then
  echo "ERROR: Docker daemon is unavailable or access is denied" >&2
  exit 1
fi

echo "Pruning dangling Docker images unused for at least 168 hours..."
docker image prune -f --filter "until=168h"

echo "Pruning Docker build cache unused for at least 168 hours..."
docker builder prune -f --filter "until=168h"

echo "Docker housekeeping completed. Volumes and containers were not pruned."
