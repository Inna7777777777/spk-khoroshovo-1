#!/usr/bin/env bash
# Read-only guest API acceptance checks. Never sends credentials or mutates data.
set -Eeuo pipefail

BASE_URL="${BASE_URL:-https://153-51-190-90.sslip.io}"
BASE_URL="${BASE_URL%/}"
TMP_BODY="$(mktemp)"
trap 'rm -f "$TMP_BODY"' EXIT

request_status() {
  local path="$1"
  curl --silent --show-error --connect-timeout 8 --max-time 25 \
    --output "$TMP_BODY" --write-out '%{http_code}' \
    "$BASE_URL$path"
}

expect_public_200() {
  local path="$1" status
  status="$(request_status "$path")"
  if [[ "$status" != "200" ]]; then
    echo "FAIL public GET $path expected=200 actual=$status" >&2
    sed -n '1,8p' "$TMP_BODY" >&2
    return 1
  fi
  echo "PASS public GET $path -> 200"
}

expect_protected() {
  local path="$1" status
  status="$(request_status "$path")"
  if [[ "$status" != "401" && "$status" != "403" ]]; then
    echo "FAIL protected GET $path expected=401-or-403 actual=$status" >&2
    sed -n '1,8p' "$TMP_BODY" >&2
    return 1
  fi
  echo "PASS protected GET $path -> $status"
}

expect_protected_post() {
  local path="$1" status
  status="$(curl --silent --show-error --connect-timeout 8 --max-time 25 \
    --output "$TMP_BODY" --write-out '%{http_code}' \
    --request POST --header 'Content-Type: application/json' --data '{}' \
    "$BASE_URL$path")"
  if [[ "$status" != "401" && "$status" != "403" ]]; then
    echo "FAIL protected POST $path expected=401-or-403 actual=$status" >&2
    sed -n '1,8p' "$TMP_BODY" >&2
    return 1
  fi
  echo "PASS protected POST $path -> $status"
}

echo "Checking public guest GET routes at $BASE_URL"
for path in \
  /api/public/landing \
  /api/weather \
  /api/forum/topics \
  /api/public/guest-chat/messages \
  /api/health \
  /api/ready \
  /health \
  /ready; do
  expect_public_200 "$path"
done

status="$(request_status /api/health)"
if ! grep -Eq '"database"[[:space:]]*:[[:space:]]*"connected"' "$TMP_BODY"; then
  echo "FAIL /api/health did not report database=connected (HTTP $status)" >&2
  sed -n '1,8p' "$TMP_BODY" >&2
  exit 1
fi
echo "PASS /api/health reports database=connected (infrastructure only)"

echo "Checking protected guest GET routes"
for path in \
  /api/documents \
  /api/portal/gate-cameras \
  /api/admin/users \
  /api/private-chat/conversations \
  /api/meetings \
  /api/messengers/whatsapp/link-status; do
  expect_protected "$path"
done

expect_protected_post /api/public/guest-chat/messages

echo "PUBLIC_API_ACCEPTANCE_OK"
