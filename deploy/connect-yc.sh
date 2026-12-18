#!/usr/bin/env bash
set -Eeuo pipefail

PUBLIC_IP="${1:-153.51.190.90}"
SSH_USER="${2:-spk}"
KEY_FILE="${HOME}/.ssh/vm_key"
PUB_FILE="${KEY_FILE}.pub"
REPOSITORY="https://github.com/Inna7777777777/spk-khoroshovo-1.git"

if [[ ! "$PUBLIC_IP" =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$ ]]; then
  echo "Usage: $0 [public-ipv4] [ssh-login]" >&2
  echo "Invalid public IPv4 address: $PUBLIC_IP" >&2
  exit 2
fi
for octet in "${BASH_REMATCH[@]:1}"; do
  if (( 10#$octet > 255 )); then
    echo "Invalid public IPv4 address: $PUBLIC_IP" >&2
    exit 2
  fi
done
if [[ ! "$SSH_USER" =~ ^[a-z_][a-z0-9_-]*\$?$ ]]; then
  echo "Invalid SSH login: use a simple Unix username." >&2
  exit 2
fi

install -d -m 0700 "$HOME/.ssh"
if [[ ! -e "$KEY_FILE" ]]; then
  ssh-keygen -q -t rsa -b 2048 -m PEM -f "$KEY_FILE" -N ""
  chmod 0600 "$KEY_FILE"
  echo "Создан SSH-ключ. Добавь этот публичный ключ в карточке ВМ Yandex Cloud:"
  cat "$PUB_FILE"
  echo
  echo "После сохранения SSH-ключа в настройках ВМ запусти эту команду ещё раз."
  exit 0
fi
if [[ ! -s "$PUB_FILE" ]]; then
  ssh-keygen -y -f "$KEY_FILE" > "$PUB_FILE"
  chmod 0644 "$PUB_FILE"
fi

APP_DOMAIN="${PUBLIC_IP//./-}.sslip.io"
echo "Подключение к $SSH_USER@$PUBLIC_IP; домен API: $APP_DOMAIN"

ssh -t -i "$KEY_FILE" \
  -o IdentitiesOnly=yes \
  -o StrictHostKeyChecking=accept-new \
  -l "$SSH_USER" "$PUBLIC_IP" \
  "set -e; rm -rf /tmp/spk-bootstrap; git clone --depth 1 --branch main '$REPOSITORY' /tmp/spk-bootstrap; sudo bash /tmp/spk-bootstrap/deploy/bootstrap-yandex-vm.sh '$APP_DOMAIN'"
