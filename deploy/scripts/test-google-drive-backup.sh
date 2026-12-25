#!/usr/bin/env bash
set -Eeuo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin" "$TMP/remotes"
: > "$TMP/rclone.conf"
chmod 600 "$TMP/rclone.conf"
cat > "$TMP/bin/rclone" <<'MOCK'
#!/usr/bin/env bash
set -Eeuo pipefail
command="$1"; shift
case "$command" in
  mkdir)
    target="$1"; remote="${target%%:*}"; path="${target#*:}"
    mkdir -p "$FAKE_REMOTE_ROOT/$remote/$path"
    ;;
  copyto)
    source="$1"; target="$2"
    if [[ "$source" == *:* ]]; then
      remote="${source%%:*}"; path="${source#*:}"
      mkdir -p "$(dirname "$target")"
      cp "$FAKE_REMOTE_ROOT/$remote/$path" "$target"
    else
      remote="${target%%:*}"; path="${target#*:}"
      mkdir -p "$FAKE_REMOTE_ROOT/$remote/$(dirname "$path")"
      cp "$source" "$FAKE_REMOTE_ROOT/$remote/$path"
    fi
    ;;
  *) echo "unexpected rclone command: $command" >&2; exit 90 ;;
esac
MOCK
chmod +x "$TMP/bin/rclone"
printf 'age-encryption.org/v1\nunit-test-ciphertext\n' > "$TMP/backup.dump.age"
export PATH="$TMP/bin:$PATH"
export FAKE_REMOTE_ROOT="$TMP/remotes"
export RCLONE_CONFIG="$TMP/rclone.conf"
export BACKUP_DRIVE_REMOTE_1=drive_a
export BACKUP_DRIVE_REMOTE_2=drive_b
export BACKUP_DRIVE_REMOTE_3=drive_c
export BACKUP_DRIVE_PATH=SPK/test
bash "$ROOT/deploy/scripts/upload-encrypted-backup-to-drives.sh" "$TMP/backup.dump.age"
for remote in drive_a drive_b drive_c; do
  count="$(find "$TMP/remotes/$remote" -type f | wc -l | tr -d ' ')"
  [[ "$count" == 2 ]]
done
# Duplicate remotes must fail before uploading anything.
export BACKUP_DRIVE_REMOTE_3=drive_a
if bash "$ROOT/deploy/scripts/upload-encrypted-backup-to-drives.sh" "$TMP/backup.dump.age" >/dev/null 2>&1; then
  echo "duplicate remote configuration unexpectedly passed" >&2
  exit 1
fi
echo "GOOGLE_DRIVE_BACKUP_TEST_OK"
