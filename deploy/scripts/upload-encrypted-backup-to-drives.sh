#!/usr/bin/env bash
# Upload an already age-encrypted PostgreSQL backup to three independent rclone remotes.
# This script never creates a database dump and never contacts the production database.
set -Eeuo pipefail
set +x
umask 077

fail() { echo "GOOGLE_DRIVE_BACKUP_FAILED reason=$1" >&2; exit 1; }

[[ $# -eq 1 ]] || fail "usage: pass-one-encrypted-age-file"
BACKUP_FILE="$1"
[[ -f "$BACKUP_FILE" && -r "$BACKUP_FILE" && -s "$BACKUP_FILE" ]] || fail "backup-file-missing-or-empty"
[[ "$BACKUP_FILE" == *.age ]] || fail "backup-file-must-have-age-extension"
IFS= read -r age_header < "$BACKUP_FILE"
[[ "$age_header" == "age-encryption.org/v1" ]] || fail "backup-file-is-not-age-encrypted"
command -v rclone >/dev/null 2>&1 || fail "rclone-not-installed"
command -v sha256sum >/dev/null 2>&1 || fail "sha256sum-not-installed"

: "${RCLONE_CONFIG:?RCLONE_CONFIG must point to a private rclone config file}"
[[ -f "$RCLONE_CONFIG" && -r "$RCLONE_CONFIG" ]] || fail "rclone-config-unavailable"
config_mode="$(stat -c '%a' "$RCLONE_CONFIG" 2>/dev/null)" || fail "cannot-check-rclone-config-permissions"
(( (8#$config_mode & 077) == 0 )) || fail "rclone-config-must-not-be-group-or-world-accessible"

remotes=("${BACKUP_DRIVE_REMOTE_1:-}" "${BACKUP_DRIVE_REMOTE_2:-}" "${BACKUP_DRIVE_REMOTE_3:-}")
for i in 0 1 2; do
  [[ "${remotes[$i]}" =~ ^[A-Za-z0-9_-]{1,64}$ ]] || fail "three-rclone-remote-names-required"
done
[[ "${remotes[0]}" != "${remotes[1]}" && "${remotes[0]}" != "${remotes[2]}" && "${remotes[1]}" != "${remotes[2]}" ]] || fail "drive-remotes-must-be-distinct"

REMOTE_PATH="${BACKUP_DRIVE_PATH:-SPK/production}"
[[ "$REMOTE_PATH" =~ ^[A-Za-z0-9._/-]{1,180}$ && "$REMOTE_PATH" != /* && "$REMOTE_PATH" != */ && "$REMOTE_PATH" != *..* ]] || fail "unsafe-remote-path"

work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT
backup_hash="$(sha256sum "$BACKUP_FILE" | awk '{print $1}')"
[[ "$backup_hash" =~ ^[a-f0-9]{64}$ ]] || fail "invalid-local-sha256"
timestamp="$(date -u -r "$BACKUP_FILE" +%Y%m%dT%H%M%SZ)"
artifact_name="production-${timestamp}-${backup_hash:0:12}.dump.age"
checksum_file="$work_dir/$artifact_name.sha256"
printf '%s  %s\n' "$backup_hash" "$artifact_name" > "$checksum_file"

echo "GOOGLE_DRIVE_BACKUP_START encrypted=true destinations=3"
for i in 0 1 2; do
  alias="drive$((i + 1))"
  remote="${remotes[$i]}"
  target_dir="$remote:$REMOTE_PATH"
  target_file="$target_dir/$artifact_name"
  target_checksum="$target_file.sha256"
  verify_file="$work_dir/$alias.download.age"
  verify_checksum="$work_dir/$alias.download.sha256"

  rclone mkdir "$target_dir"
  rclone copyto "$BACKUP_FILE" "$target_file"
  rclone copyto "$checksum_file" "$target_checksum"
  rclone copyto "$target_file" "$verify_file"
  rclone copyto "$target_checksum" "$verify_checksum"

  expected_sidecar="$(cat "$checksum_file")"
  actual_sidecar="$(cat "$verify_checksum")"
  [[ "$actual_sidecar" == "$expected_sidecar" ]] || fail "$alias-checksum-sidecar-mismatch"
  actual_hash="$(sha256sum "$verify_file" | awk '{print $1}')"
  [[ "$actual_hash" == "$backup_hash" ]] || fail "$alias-download-verification-mismatch"
  rm -f "$verify_file" "$verify_checksum"
  echo "GOOGLE_DRIVE_BACKUP_VERIFIED destination=$alias"
done

echo "GOOGLE_DRIVE_BACKUP_OK encrypted=true destinations_verified=3 artifact=$artifact_name"
