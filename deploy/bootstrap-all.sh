#!/usr/bin/env bash
# Interactive bootstrap for the optional Yandex Object Storage and GitFlic mirrors.
set -Eeuo pipefail
set +x

REPO="Inna7777777777/spk-khoroshovo-1"
DEFAULT_BUCKET="spk-khoroshovo-1-web"
MODE="static"
API_URL=""

usage() {
  cat <<'USAGE'
Usage: deploy/bootstrap-all.sh [--mode static|api] [--api-url HTTPS_URL]

Examples:
  deploy/bootstrap-all.sh
  deploy/bootstrap-all.sh --mode api --api-url https://api.example.ru/api
USAGE
}

while (($#)); do
  case "$1" in
    --mode)
      (($# >= 2)) || { echo "Missing value for --mode" >&2; exit 2; }
      MODE="$2"; shift 2 ;;
    --api-url)
      (($# >= 2)) || { echo "Missing value for --api-url" >&2; exit 2; }
      API_URL="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
done

[[ "$MODE" == "static" || "$MODE" == "api" ]] || {
  echo "--mode must be static or api" >&2; exit 2;
}
if [[ "$MODE" == "api" ]]; then
  [[ "$API_URL" =~ ^https://[^/[:space:]]+(/[^[:space:]]*)?$ ]] || {
    echo "API mode requires --api-url with a valid HTTPS URL (for example https://api.example.ru/api)." >&2
    exit 2
  }
elif [[ -n "$API_URL" ]]; then
  echo "--api-url is only valid with --mode api." >&2
  exit 2
fi

for tool in yc gh jq aws curl; do
  command -v "$tool" >/dev/null 2>&1 || {
    echo "Required command not found: $tool" >&2
    exit 1
  }
done

echo "Yandex Cloud authentication must already be configured (yc init / authorized profile)."
yc config list >/dev/null

read -r -p "YC_BUCKET_NAME [$DEFAULT_BUCKET]: " YC_BUCKET_NAME
YC_BUCKET_NAME="${YC_BUCKET_NAME:-$DEFAULT_BUCKET}"
read -r -p "YC_FOLDER_ID: " YC_FOLDER_ID
[[ -n "$YC_FOLDER_ID" ]] || { echo "YC_FOLDER_ID is required." >&2; exit 1; }

echo "Checking Object Storage bucket '$YC_BUCKET_NAME'..."
BUCKETS_JSON="$(yc storage bucket list --folder-id "$YC_FOLDER_ID" --format json)"
if ! jq -e --arg name "$YC_BUCKET_NAME" 'any(.[]?; .name == $name)' <<<"$BUCKETS_JSON" >/dev/null; then
  echo "Creating bucket..."
  yc storage bucket create --name "$YC_BUCKET_NAME" --folder-id "$YC_FOLDER_ID" >/dev/null
else
  echo "Bucket already exists; keeping it."
fi

echo "Configuring static website documents..."
yc storage bucket update --name "$YC_BUCKET_NAME" --website-settings '{"index":"index.html","error":"index.html"}' --public-read >/dev/null

SA_NAME="spk-khoroshovo-1-web-uploader"
if SA_JSON="$(yc iam service-account get --name "$SA_NAME" --folder-id "$YC_FOLDER_ID" --format json 2>/dev/null)"; then
  SA_ID="$(jq -r '.id // empty' <<<"$SA_JSON")"
  echo "Using existing service account '$SA_NAME'."
else
  echo "Creating service account '$SA_NAME'..."
  SA_JSON="$(yc iam service-account create --name "$SA_NAME" --description "Upload static site for $REPO" --folder-id "$YC_FOLDER_ID" --format json)"
  SA_ID="$(jq -r '.id // empty' <<<"$SA_JSON")"
fi
[[ -n "$SA_ID" ]] || { echo "Could not determine service-account ID." >&2; exit 1; }

BUCKET_JSON="$(yc storage bucket get "$YC_BUCKET_NAME" --folder-id "$YC_FOLDER_ID" --format json)"
BUCKET_ID="$(jq -r '.resource_id // empty' <<<"$BUCKET_JSON")"
[[ -n "$BUCKET_ID" ]] || { echo "Could not determine bucket resource ID." >&2; exit 1; }
echo "Granting storage.uploader on the bucket..."
IAM_TOKEN="$(yc iam create-token)"
BINDING_BODY="$(jq -n --arg serviceAccountId "$SA_ID" '{accessBindingDeltas:[{action:"ADD",accessBinding:{roleId:"storage.uploader",subject:{id:$serviceAccountId,type:"serviceAccount"}}}]}')"
BINDING_OPERATION="$(curl -fsS -X PATCH \
  -H "Authorization: Bearer $IAM_TOKEN" \
  -H "Content-Type: application/json" \
  --data "$BINDING_BODY" \
  "https://storage.api.cloud.yandex.net/storage/v1/buckets/$BUCKET_ID:updateAccessBindings")"
BINDING_OPERATION_ID="$(jq -r '.id // empty' <<<"$BINDING_OPERATION")"
[[ -n "$BINDING_OPERATION_ID" ]] || { echo "Yandex Cloud did not return an access-binding operation ID." >&2; exit 1; }
yc operation wait "$BINDING_OPERATION_ID" >/dev/null
unset IAM_TOKEN BINDING_BODY BINDING_OPERATION

echo "Issuing a fresh static access key (secret is kept out of terminal output)..."
KEY_JSON="$(yc iam access-key create --service-account-id "$SA_ID" --description "GitHub Actions uploader for $REPO" --format json)"
YC_SA_KEY_ID="$(jq -r '.access_key.key_id // .key_id // empty' <<<"$KEY_JSON")"
YC_SA_SECRET_KEY="$(jq -r '.secret // .secret_access_key // empty' <<<"$KEY_JSON")"
[[ -n "$YC_SA_KEY_ID" && -n "$YC_SA_SECRET_KEY" ]] || {
  echo "Yandex CLI response did not contain the expected access-key fields; no GitHub secrets were changed." >&2
  exit 1
}

echo "Saving Yandex settings to GitHub Actions..."
gh variable set YC_BUCKET_NAME --body "$YC_BUCKET_NAME" --repo "$REPO"
printf '%s' "$YC_SA_KEY_ID" | gh secret set YC_SA_KEY_ID --repo "$REPO"
printf '%s' "$YC_SA_SECRET_KEY" | gh secret set YC_SA_SECRET_KEY --repo "$REPO"
unset KEY_JSON

echo
echo "Optional GitFlic mirror (press Enter at the URL prompt to skip)."
read -r -p "GITFLIC_REMOTE_URL: " GITFLIC_REMOTE_URL
if [[ -n "$GITFLIC_REMOTE_URL" ]]; then
  read -r -s -p "GITFLIC_TOKEN (hidden input): " GITFLIC_TOKEN
  printf '\n'
  if [[ "$GITFLIC_REMOTE_URL" != https://* || "$GITFLIC_REMOTE_URL" =~ ^https://[^/]*@ ]]; then
    echo "GitFlic remote must be HTTPS and must not contain embedded credentials." >&2
    exit 1
  fi
  if [[ -n "$GITFLIC_TOKEN" ]]; then
    printf '%s' "$GITFLIC_REMOTE_URL" | gh secret set GITFLIC_REMOTE_URL --repo "$REPO"
    printf '%s' "$GITFLIC_TOKEN" | gh secret set GITFLIC_TOKEN --repo "$REPO"
    echo "GitFlic URL and token saved as repository secrets."
  else
    echo "Empty GitFlic token; skipping GitFlic configuration."
  fi
  unset GITFLIC_TOKEN
else
  echo "GitFlic configuration skipped."
fi

RUNTIME_CONFIG="$(mktemp)"
cleanup() { rm -f "$RUNTIME_CONFIG"; }
trap cleanup EXIT
if [[ "$MODE" == "api" ]]; then
  jq -n --arg apiUrl "$API_URL" '{dataSource:"api",apiUrl:$apiUrl,captchaProvider:"hmac",esiaOptional:true}' >"$RUNTIME_CONFIG"
else
  jq -n '{dataSource:"static",captchaProvider:"hmac",esiaOptional:true}' >"$RUNTIME_CONFIG"
fi
jq -e '(.dataSource == "static" or .dataSource == "api") and (.captchaProvider == "hmac") and (.esiaOptional == true) and (if .dataSource == "api" then (.apiUrl | startswith("https://")) else true end)' "$RUNTIME_CONFIG" >/dev/null
echo "Created a validated public runtime-config.json in a temporary file (no secrets)."

echo "Uploading runtime-config.json separately (ordinary mirror sync excludes this object)..."
AWS_ACCESS_KEY_ID="$YC_SA_KEY_ID" AWS_SECRET_ACCESS_KEY="$YC_SA_SECRET_KEY" \
  aws s3 cp "$RUNTIME_CONFIG" "s3://$YC_BUCKET_NAME/runtime-config.json" \
    --endpoint-url https://storage.yandexcloud.net --region ru-central1 \
    --content-type application/json
unset YC_SA_KEY_ID YC_SA_SECRET_KEY
echo
echo "Dispatching GitHub Pages deployment for main..."
gh workflow run deploy-pages.yml --ref main --repo "$REPO"

echo "Requested workflow run: https://github.com/$REPO/actions/workflows/deploy-pages.yml"
if [[ "$MODE" == "api" ]]; then
  API_ORIGIN="${API_URL%%/api*}"
  echo "Health check (replace host if your API is mounted elsewhere):"
  echo "  curl -fsS \"$API_ORIGIN/api/health\""
  echo "Also verify the public runtime file:"
  echo "  curl -fsS \"https://<SITE_HOST>/runtime-config.json\""
else
  echo "Static mode selected. To enable API mode later, rerun with --mode api --api-url https://<API_HOST>/api."
fi
echo "Bootstrap completed. Verify the dispatched workflow and the public site before announcing the mirror as live."
