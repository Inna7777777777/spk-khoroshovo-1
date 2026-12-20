# Перенос СПК «ХОРОШОВО-1» на Timeweb Cloud

> Актуальная универсальная инструкция для Timeweb Cloud, Yandex Cloud и любого VPS: [MIGRATE_ANY_VPS.md](./MIGRATE_ANY_VPS.md). В ней описаны именованный том `app_storage`, backup/restore-скрипты и перенос старых BYTEA-документов. Эта страница сохранена как краткая инструкция для Timeweb.

Инструкция рассчитана на перенос production-стека Docker Compose: PostgreSQL 16, API, web, Caddy, LiveKit и MediaMTX. Команды выполняются на старом сервере и новом VPS от пользователя с доступом к Docker.

## 0. Подготовка

1. Назначьте домен, например `spk.example.org`, и направьте A/AAAA-записи на новый VPS.
2. Установите на Timeweb Cloud Docker Engine и Docker Compose plugin.
3. Убедитесь, что на новом VPS доступны DNS и исходящие HTTPS-соединения.
4. Не переносите старый `153-51-190-90.sslip.io`: `APP_DOMAIN`, `APP_ORIGIN`, `CORS_ALLOWED_ORIGINS` и `LIVEKIT_URL` должны указывать на новый домен.

## 1. Резервная копия старого сервера

На старом сервере из корня checkout выполните единый backup-скрипт. Он создаёт PostgreSQL dump, архив именованного volume `app_storage` и `SHA256SUMS`:

```bash
# Для нестандартного расположения файла окружения:
ENV_FILE=/path/to/production.env bash deploy/scripts/backup.sh ~/spk-migration
# В стандартной установке .env определяется автоматически:
bash deploy/scripts/backup.sh ~/spk-migration
```

Проверьте файлы и контрольные суммы, затем передайте весь каталог на новый VPS:

```bash
cd ~/spk-migration
sha256sum --check SHA256SUMS
scp -r ~/spk-migration user@NEW_VPS_IP:~/
```

## 2. Клонирование main и настройка окружения

```bash
sudo mkdir -p /opt/spk-khoroshovo-1
sudo chown "$USER":"$USER" /opt/spk-khoroshovo-1
git clone --branch main --single-branch https://github.com/Inna7777777777/spk-khoroshovo-1.git /opt/spk-khoroshovo-1
cd /opt/spk-khoroshovo-1
export ENV_FILE="${ENV_FILE:-/opt/spk-khoroshovo-1/.env}"
cp .env.example .env
chmod 600 .env
```

Отредактируйте `.env` и обязательно задайте:

- `APP_DOMAIN` — DNS-имя нового VPS без схемы и пути;
- `APP_ORIGIN=https://ВАШ_ДОМЕН`;
- `CORS_ALLOWED_ORIGINS=https://ВАШ_ДОМЕН`;
- `LIVEKIT_URL=wss://ВАШ_ДОМЕН/livekit`;
- `DATABASE_URL=postgresql://spk:URL_ENCODED_PASSWORD@postgres:5432/spk?schema=public`;
- `POSTGRES_PASSWORD` — тот же пароль, что в `DATABASE_URL`, URL-кодированный только внутри URL;
- `JWT_SECRET` — не менее 32 случайных байт;
- `LIVEKIT_API_KEY` и `LIVEKIT_API_SECRET`;
- `ACME_EMAIL` — действующий адрес для Let's Encrypt;
- `AUTH_COOKIE_SECURE=true`.

Для генерации секретов:

```bash
openssl rand -hex 32
```

Не коммитьте `.env`, дампы, архивы и реальные ключи в Git.

## 3. Файрвол Timeweb Cloud

Разрешите входящие соединения:

| Порт | Протокол | Назначение |
|---|---|---|
| 80 | TCP | ACME HTTP challenge / перенаправление Caddy |
| 443 | TCP | HTTPS, сайт и API |
| 443 | UDP | HTTP/3 Caddy (необязательно) |
| 7881 | TCP | LiveKit RTC TCP fallback |
| 50000–50100 | UDP | LiveKit media |
| 8189 | TCP и UDP | MediaMTX WebRTC ICE |

PostgreSQL (5432), API (4000), LiveKit HTTP (7880) и MediaMTX HLS/WebRTC HTTP (8888/8889) наружу не публикуются: они доступны внутри Docker-сети. Не открывайте 5432 всему интернету.

## 4. Восстановление базы и файлового тома

После клонирования репозитория и настройки `.env` выполните:

```bash
cd /opt/spk-khoroshovo-1
export ENV_FILE="${ENV_FILE:-/opt/spk-khoroshovo-1/.env}"
bash deploy/scripts/restore.sh ~/spk-migration
```

Скрипт проверяет контрольные суммы до любых операций, запускает PostgreSQL, просит ввести `RESTORE`, восстанавливает базу и распаковывает `app_storage.tar.gz` в именованный volume `app_storage`. Используйте новую пустую базу/том либо осознанно подготовленную цель: восстановление не предназначено для слияния с рабочими данными.

## 5. Миграции Prisma и запуск стека

```bash
docker compose --env-file "$ENV_FILE" -f deploy/docker-compose.prod.yml run --rm api pnpm --filter @spk/db exec prisma migrate deploy --schema prisma/schema.prisma
docker compose --env-file "$ENV_FILE" -f deploy/docker-compose.prod.yml up -d --build
docker compose --env-file "$ENV_FILE" -f deploy/docker-compose.prod.yml ps
docker compose --env-file "$ENV_FILE" -f deploy/docker-compose.prod.yml logs --tail=100 postgres api web caddy livekit mediamtx
```

Caddy получает домен из `APP_DOMAIN`. LiveKit доступен через `/livekit`; камеры MediaMTX — через `/cameras/hls/` и `/cameras/webrtc/`. Пустые `CAM_CENTRAL_RTSP_URL` и `CAM_FIRE_RTSP_URL` означают, что соответствующие MediaMTX paths ожидают publisher; сам сервис при этом должен оставаться запущенным. После подключения камер задайте RTSP URL в серверном `.env` и перезапустите MediaMTX:

```bash
docker compose --env-file "$ENV_FILE" -f deploy/docker-compose.prod.yml up -d --force-recreate mediamtx
```

## 6. Проверка

```bash
curl --fail https://ВАШ_ДОМЕН/health
curl --fail https://ВАШ_ДОМЕН/ready
```

Проверка интеграций `/api/integrations/status` требует действующей сессии администратора и разрешения `integrations:manage`; это не публичный health endpoint. Откройте её из авторизованного кабинета администратора либо выполните запрос с действующей session-cookie:

```bash
curl --fail --cookie 'spk_session=ВАША_АДМИНСКАЯ_COOKIE' https://ВАШ_ДОМЕН/api/integrations/status
```

Убедитесь, что в ответе нет значений секретов, а статусы отражают заполненные переменные окружения. Дополнительно проверьте вход в кабинет, скачивание ранее загруженного документа, LiveKit-звонок и доступность HLS/WebRTC после подключения камер.

## 7. Что переносится и где хранится

- PostgreSQL: логический dump базы; данные PostgreSQL размещаются в именованном Docker volume `postgres_data`.
- Файлы приложения: весь именованный volume `app_storage` (включая `/data/storage/<год>/<категория>/<участок-или-common>/...`).
- Caddy TLS-сертификаты и состояние: именованные volumes `caddy_data` и `caddy_config` (резервируются отдельно при необходимости).
- Конфигурация приложения: Git `main` плюс защищённый `.env`; реальные секреты в Git не добавляются.
- Если в старой инсталляции есть отдельные каталоги вложений, переносите их отдельным архивом, как описано в шаге 1.

Перед удалением старого сервера выполните контрольный вход и выборочное скачивание нескольких документов на новом VPS, сравните размеры и SHA-256, а также сохраните исходный дамп до завершения приёмки.
