# Универсальный перенос СПК «ХОРОШОВО-1» на любой VPS / Docker-хост

Инструкция подходит для Timeweb Cloud, Yandex Cloud, Selectel, Beget, REG.RU и собственного Linux-сервера. Все публичные адреса задаются через `.env`; в репозитории нет привязки к IP старого сервера.

## 0. Требования

- Linux x86_64/arm64 с поддерживаемой Docker Engine и Docker Compose v2.
- DNS-домен, A-запись которого указывает на новый VPS.
- Входящие TCP 80/443; дополнительные порты для LiveKit и MediaMTX указаны ниже.
- Достаточно места для PostgreSQL, тома `app_storage` и резервных копий.
- Доступ к старому серверу, PostgreSQL и Docker volumes.

## 1. Создать резервную копию на старом сервере

На старом сервере из корня репозитория/установки:

```bash
ENV_FILE=/path/to/production.env bash deploy/scripts/backup.sh
# In the standard layout the script auto-detects .env:
bash deploy/scripts/backup.sh
```

Скрипт создаёт отдельную папку резервной копии с файлами:
- `postgres.dump` — логический PostgreSQL dump в custom format;
- `app_storage.tar.gz` — архив именованного Docker volume `app_storage`;
- `SHA256SUMS` — контрольные суммы обоих файлов.

Если на старом сервере ещё не было тома `app_storage`, старые вложения в `DocumentVersion.content` (BYTEA) всё равно входят в дамп PostgreSQL. После развёртывания запустите перенос BYTEA в файловое хранилище (раздел 7).

Передавайте папку резервной копии защищённым каналом. Не помещайте её в Git.

## 2. Установить Docker, клонировать main и настроить .env

Установите Docker Engine и Compose plugin по официальной инструкции для выбранного дистрибутива. Затем:

```bash
sudo mkdir -p /opt/spk-khoroshovo-1
sudo chown "$USER":"$USER" /opt/spk-khoroshovo-1
git clone --branch main --single-branch https://github.com/Inna7777777777/spk-khoroshovo-1.git /opt/spk-khoroshovo-1
cd /opt/spk-khoroshovo-1
export ENV_FILE="${ENV_FILE:-/opt/spk-khoroshovo-1/.env}"
cp .env.example .env
chmod 600 .env
```

Заполните `.env` реальными значениями только на сервере:
- `APP_DOMAIN=ваш.домен` — только hostname, без схемы и пути;
- `APP_ORIGIN=https://ваш.домен`;
- `CORS_ALLOWED_ORIGINS=https://ваш.домен` (несколько origin через запятую);
- `LIVEKIT_URL=wss://ваш.домен/livekit`;
- `DATABASE_URL` — адрес PostgreSQL внутри Compose;
- `POSTGRES_PASSWORD` и тот же пароль в `DATABASE_URL` (URL-кодировать спецсимволы);
- `JWT_SECRET` — не менее 32 случайных байт;
- `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `ACME_EMAIL`;
- `AUTH_COOKIE_SECURE=true`;
- `STORAGE_DRIVER=fs`, `STORAGE_ROOT=/data/storage`.

Сгенерировать секрет можно командой `openssl rand -hex 32`. Не копируйте старый IP в `APP_DOMAIN`, `APP_ORIGIN`, `CORS_ALLOWED_ORIGINS`, `LIVEKIT_URL` или конфигурацию Caddy. Caddy и прокси используют значения из окружения.

## 3. Настроить сеть и файрвол

Откройте входящие порты только по назначению:

| Порт | Протокол | Назначение |
|---|---|---|
| 80 | TCP | ACME challenge / HTTP redirect |
| 443 | TCP | HTTPS сайта и API |
| 443 | UDP | HTTP/3 (опционально) |
| 7881 | TCP | LiveKit RTC TCP fallback |
| 50000–50100 | UDP | LiveKit media |
| 8189 | TCP + UDP | MediaMTX WebRTC ICE |
| 7880, 8888, 8889, 5432 | — | Не публиковать в интернет; внутренние Docker endpoints |

### Timeweb Cloud

1. В панели Timeweb Cloud добавьте правила входящего трафика для TCP 80/443, TCP 7881, UDP 50000–50100 и TCP+UDP 8189.
2. Если включён UFW, разрешите те же порты:
   ```bash
   sudo ufw allow 80/tcp
   sudo ufw allow 443/tcp
   sudo ufw allow 7881/tcp
   sudo ufw allow 50000:50100/udp
   sudo ufw allow 8189/tcp
   sudo ufw allow 8189/udp
   sudo ufw status verbose
   ```
3. Не открывайте PostgreSQL 5432 наружу.

### Yandex Cloud

1. В группе безопасности VPC для сетевого интерфейса ВМ добавьте входящие правила:
   - TCP 80 и TCP 443;
   - TCP 7881;
   - UDP 50000–50100;
   - TCP 8189 и UDP 8189.
2. Источник ограничьте доверенными адресами, где это возможно; публичными должны оставаться только сервисные порты, необходимые клиентам.
3. Если на ВМ используется UFW, повторите правила локально.
4. Для Object Storage S3 можно отдельно настроить S3-совместимый backend/backup bucket. Текущий драйвер приложения `fs|db`; для прямого S3-драйвера потребуется отдельная реализация и настройки endpoint/bucket/credentials. Не указывайте S3 в `STORAGE_DRIVER` до появления такого драйвера.

### Другой VPS / собственный сервер

Настройте security group, облачный firewall и/или локальный UFW/nftables на тот же набор портов. Проверьте, что провайдер не блокирует UDP для LiveKit/WebRTC. Не публикуйте PostgreSQL, API и внутренние HTTP-порты MediaMTX/LiveKit.

## 4. Передать backup и восстановить данные

Скопируйте каталог резервной копии на новый сервер, например через SCP:

```bash
scp -r user@OLD_VPS:/path/to/backups/20261220T120000Z ~/spk-backup
```

В новом checkout запустите восстановление:

```bash
cd /opt/spk-khoroshovo-1
export ENV_FILE="${ENV_FILE:-/opt/spk-khoroshovo-1/.env}"
bash deploy/scripts/restore.sh ~/spk-backup
```

Скрипт сначала сверяет `SHA256SUMS`, затем просит явно подтвердить восстановление PostgreSQL. Оба скрипта используют `docker compose --env-file "$ENV_FILE"`; `.env` не исполняется через `source`. Backup включает PostgreSQL и весь именованный volume `app_storage`. Восстанавливайте dump в новую пустую базу или заранее подготовленную базу; не накладывайте его на действующую базу с нужными данными. Архив распаковывается в именованный volume `app_storage`. Исходные архивы не удаляются.

## 5. Запустить проект

```bash
docker compose --env-file "$ENV_FILE" -f deploy/docker-compose.prod.yml up -d --build
docker compose --env-file "$ENV_FILE" -f deploy/docker-compose.prod.yml ps
docker compose --env-file "$ENV_FILE" -f deploy/docker-compose.prod.yml logs --tail=100 postgres api web caddy livekit mediamtx
```

Если база восстановлена из дампа, примените миграции Prisma:

```bash
docker compose --env-file "$ENV_FILE" -f deploy/docker-compose.prod.yml run --rm api pnpm --filter @spk/db exec prisma migrate deploy --schema prisma/schema.prisma
```

Проверьте публичные endpoints:

```bash
curl --fail https://ВАШ_ДОМЕН/health
curl --fail https://ВАШ_ДОМЕН/ready
```

Статус интеграций требует авторизованной административной сессии и permission `integrations:manage`:

```bash
curl --fail --cookie 'spk_session=ADMIN_SESSION_COOKIE' "https://ВАШ_ДОМЕН/api/integrations/status"
```

Проверьте вход в кабинет, список и скачивание документов, LiveKit-звонок и HLS/WebRTC после настройки источников камер.

## 6. Файловое хранилище документов

По умолчанию новые документы сохраняются в именованный Docker volume `app_storage`:
```
/data/storage/<год>/<категория>/<plot-N или common>/<version-id>-v<версия>-<безопасное-имя-файла>
```

Переменные:
- `STORAGE_DRIVER=fs` — файловая система (рекомендуется, значение по умолчанию);
- `STORAGE_ROOT=/data/storage` — корень, примонтированный из `app_storage`;
- `STORAGE_DRIVER=db` — совместимый режим, сохраняющий новые байты в PostgreSQL BYTEA.

В БД сохраняются относительный `storagePath`, размер и SHA-256. Старые версии без `storagePath` читаются из BYTEA. Не удаляйте `DocumentVersion.content` до отдельного подтверждения миграции и проверки резервных копий.

## 7. Перенести старые BYTEA-файлы в файловое хранилище

После восстановления БД, запуска PostgreSQL и создания тома `app_storage`:

```bash
STORAGE_DRIVER=fs docker compose --env-file "$ENV_FILE" -f deploy/docker-compose.prod.yml run --rm api pnpm --filter @spk/api migrate:documents:fs
```

Скрипт проверяет исходный BYTEA по размеру и SHA-256, пишет файл в структуру каталогов, повторно читает его с диска и проверяет SHA-256. Только после проверки записывает относительный `storagePath` и `s3Key` в БД. Исходный BYTEA остаётся на месте. Повторный запуск безопасен: уже перенесённые файлы сверяются и пропускаются.

## 8. Резервное копирование на новом хосте

Регулярно запускайте:

```bash
bash deploy/scripts/backup.sh
```

Храните копии вне VPS и шифруйте их при передаче/хранении. Настройте расписание cron/systemd timer и политику ротации отдельно от приложения. Проверяйте восстановление на тестовом хосте.

## 9. Приёмка переноса

- DNS ведёт на новый VPS; TLS-сертификат Caddy выпущен.
- `/health` и `/ready` отвечают успешно.
- `/api/integrations/status` показывает корректные статусы без раскрытия секретов.
- Проверены пользовательские роли и доступ только к собственным документам.
- Скачанные документы совпадают по SHA-256 с метаданными.
- Проверены звонок LiveKit и подключение камер.
- Новый backup создан и тестовое восстановление прошло успешно.
- Старый сервер и исходные архивы не удаляются до завершения приёмки.
