#!/usr/bin/env bash
set -Eeuo pipefail

REPOSITORY="https://github.com/Inna7777777777/spk-khoroshovo-1.git"
APP_DIR="/opt/spk-khoroshovo-1"
DEPLOY_USER="deploy"
SSH_DIR="/home/${DEPLOY_USER}/.ssh"
KEY_NAME="id_ed25519_github_actions"

APP_DOMAIN="${1:-${APP_DOMAIN:-}}"
if [[ -z "${APP_DOMAIN//[[:space:]]/}" ]]; then
  echo "Usage: sudo bash deploy/bootstrap-yandex-vm.sh <api-domain>" >&2
  echo "   or: sudo APP_DOMAIN=api.example.ru bash deploy/bootstrap-yandex-vm.sh" >&2
  exit 2
fi
if [[ ! "$APP_DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ || "$APP_DOMAIN" == *..* ]]; then
  echo "Invalid API domain: use a hostname only (without scheme, port or path)." >&2
  exit 2
fi

if [[ "${EUID}" -ne 0 ]]; then
  echo "Run this script as root, for example: sudo bash $0 $APP_DOMAIN" >&2
  exit 1
fi
if [[ ! -r /etc/os-release ]]; then
  echo "Cannot identify operating system." >&2
  exit 1
fi
. /etc/os-release
if [[ "${ID:-}" != ubuntu || "${VERSION_ID:-}" != 24.04 ]]; then
  echo "This bootstrap is intended for Ubuntu 24.04; found ${PRETTY_NAME:-unknown}." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl git openssl gnupg

if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  . /etc/os-release
  printf '%s\n' \
    "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker

if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
  useradd --create-home --shell /bin/bash "$DEPLOY_USER"
fi
usermod -aG docker "$DEPLOY_USER"
install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" -m 0700 "$SSH_DIR"
touch "$SSH_DIR/authorized_keys"
chown "$DEPLOY_USER:$DEPLOY_USER" "$SSH_DIR/authorized_keys"
chmod 0600 "$SSH_DIR/authorized_keys"

KEY_PATH="$SSH_DIR/$KEY_NAME"
if [[ ! -s "$KEY_PATH" || ! -s "$KEY_PATH.pub" ]]; then
  rm -f "$KEY_PATH" "$KEY_PATH.pub"
  runuser -u "$DEPLOY_USER" -- ssh-keygen -q -t ed25519 -N '' -C "github-actions-spk-khoroshovo-1" -f "$KEY_PATH"
fi
if ! grep -qxF "$(cat "$KEY_PATH.pub")" "$SSH_DIR/authorized_keys"; then
  cat "$KEY_PATH.pub" >> "$SSH_DIR/authorized_keys"
fi
chown "$DEPLOY_USER:$DEPLOY_USER" "$KEY_PATH" "$KEY_PATH.pub" "$SSH_DIR/authorized_keys"
chmod 0600 "$KEY_PATH" "$SSH_DIR/authorized_keys"
chmod 0644 "$KEY_PATH.pub"
chmod 0700 "$SSH_DIR"

install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" -m 0755 /opt
if [[ ! -d "$APP_DIR/.git" ]]; then
  if [[ -e "$APP_DIR" ]]; then
    echo "$APP_DIR exists but is not a Git checkout; refusing to overwrite it." >&2
    exit 1
  fi
  install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_DIR"
  runuser -u "$DEPLOY_USER" -- git -C "$APP_DIR" init --object-format=sha256
  runuser -u "$DEPLOY_USER" -- git -C "$APP_DIR" remote add origin "$REPOSITORY"
fi
runuser -u "$DEPLOY_USER" -- git -C "$APP_DIR" remote set-url origin "$REPOSITORY"
runuser -u "$DEPLOY_USER" -- git -C "$APP_DIR" fetch --depth=1 origin main
runuser -u "$DEPLOY_USER" -- git -C "$APP_DIR" checkout -B main FETCH_HEAD
chown -R "$DEPLOY_USER:$DEPLOY_USER" "$APP_DIR"

ENV_FILE="$APP_DIR/.env"
if [[ ! -e "$ENV_FILE" ]]; then
  if [[ ! -f "$APP_DIR/.env.example" ]]; then
    echo "Missing $APP_DIR/.env.example; cannot create initial environment." >&2
    exit 1
  fi
  install -o "$DEPLOY_USER" -g "$DEPLOY_USER" -m 0600 "$APP_DIR/.env.example" "$ENV_FILE"

  set_env() {
    local key="$1" value="$2" tmp
    tmp="$(mktemp)"
    awk -v key="$key" -v value="$value" '
      BEGIN { found=0 }
      index($0, key "=") == 1 { if (!found) print key "=" value; found=1; next }
      { print }
      END { if (!found) print key "=" value }
    ' "$ENV_FILE" > "$tmp"
    cat "$tmp" > "$ENV_FILE"
    rm -f "$tmp"
  }

  MOCK_SECRET="$(openssl rand -hex 32)"
  set_env APP_DOMAIN "$APP_DOMAIN"
  set_env APP_ORIGIN "https://$APP_DOMAIN"
  set_env API_DOMAIN "$APP_DOMAIN"
  set_env CORS_ALLOWED_ORIGINS "https://inna7777777777.github.io,https://$APP_DOMAIN"
  set_env ACQUIRING_PROVIDER "mock"
  set_env ACQUIRING_MOCK_WEBHOOK_SECRET "$MOCK_SECRET"
  set_env RSHB_ACQUIRING_RETURN_URL "https://inna7777777777.github.io/spk-khoroshovo-1/"
  set_env RSHB_ACQUIRING_FAIL_URL "https://inna7777777777.github.io/spk-khoroshovo-1/"
  set_env RSHB_ACQUIRING_CALLBACK_URL "https://$APP_DOMAIN/api/payments/provider/webhook"
  set_env RSHB_ACQUIRING_REQUIRE_FISCAL_RECEIPT "false"
  set_env RSHB_ACQUIRING_BASE_URL ""
  set_env RSHB_ACQUIRING_USERNAME ""
  set_env RSHB_ACQUIRING_PASSWORD ""
  set_env RSHB_ACQUIRING_TOKEN ""
  set_env RSHB_ACQUIRING_REGISTER_PATH "register.do"
  set_env RSHB_ACQUIRING_STATUS_PATH "getOrderStatusExtended.do"
  set_env RSHB_ACQUIRING_RECEIPT_STATUS_PATH "getReceiptStatus.do"
  set_env RSHB_ACQUIRING_WEBHOOK_SECRET ""
  chown "$DEPLOY_USER:$DEPLOY_USER" "$ENV_FILE"
  chmod 0600 "$ENV_FILE"
  echo "Created initial .env with mock acquiring mode."
else
  echo "Existing .env found; left unchanged."
fi

echo
echo "Bootstrap completed."
echo "Yandex Cloud Security Group: allow inbound TCP ports 22 (SSH), 80 (HTTP/ACME), 443 (HTTPS)."
echo "GitHub repository Settings -> Secrets and variables -> Actions:"
echo "  Secret VPS_HOST       = this VM's public IP address or DNS name"
echo "  Secret VPS_USER       = deploy"
echo "  Secret VPS_SSH_KEY    = private key stored on this VM at: $KEY_PATH"
echo "  Variable VPS_APP_DIR  = $APP_DIR"
echo "To retrieve the private key securely, log in to this VM and read $KEY_PATH; paste its full contents into the GitHub Actions secret VPS_SSH_KEY. Never commit or print the key into logs."
echo "The deploy user was added to the docker group; start a new SSH session for the new group membership to take effect."
