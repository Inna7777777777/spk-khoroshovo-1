# Перенос СПК «ХОРОШОВО-1» на Timeweb Cloud

> Актуальная универсальная инструкция для Timeweb Cloud, Yandex Cloud и любого VPS: [MIGRATE_ANY_VPS.md](./MIGRATE_ANY_VPS.md). В ней описаны именованный том `app_storage`, backup/restore-скрипты и перенос старых BYTEA-документов. Эта страница сохранена как краткая инструкция для Timeweb.

Инструкция рассчитана на перенос production-стека Docker Compose: PostgreSQL 16, API, web, Caddy, LiveKit и MediaMTX. Команды выполняются на старом сервере и новом VPS от пользователя с доступом к Docker.

## 0. Подготовка

1. Назначьте домен, например `spk.example.org`, и направьте A/AAAA-записи на новый VPS.
2. Установите на Timeweb Cloud Docker Engine и Docker Compose plugin.
3. Убедитесь, что на новом VPS доступны DNS и исходящие HTTPS-соединения.
4. Не переносите старый `153-51-190-90.sslip.io`: `APP_DOMAIN`, `APP_ORIGIN`, `CORS_ALLOWED_ORIGINS` и `LIVEKIT_URL` должны указывать на новый домен.

## 1. Резервная копия старого сервера

Сначала определите имя контейнера PostgreSQL и параметры подключения. Ниже `postgres` — имя сервиса/контейнера, а `spk` — имя базы и пользователя; замените их на фактические значения старого сервера.

```bash
mkdir -p ~/spk-migration
docker exec postgres pg_dump -U spk -d spk -Fc > ~/spk-migration/spk.dump
```

Проверьте, что дамп не пустой:

```bash
test -s ~/spk-migration/spk.dump
pg_restore --list ~/spk-migration/spk.dump | head
```

Файлы документов текущей серверной модели сохраняются в PostgreSQL (`DocumentVersion.content`, BYTEA), поэтому входят в `pg_dump`. Если на старой установке дополнительно использовался файловый каталог вложений, архивируйте его отдельно, например:

```bash
sudo tar -czf ~/spk-migration/uploads-extra.tar.gz -C /путь/к/старому/storage .
```

Не создавайте пустой архив вместо отсутствующего каталога. Передайте резервные копии на новый VPS защищённым каналом:

```bash
scp ~/spk-migration/spk.dump user@NEW_VPS_IP:~/spk-migration/
# Если существует дополнительный каталог:
scp ~/spk-migration/uploads-extra.tar.gz user@NEW_VPS_IP:~/spk-migration/
```

## 2. Клонирование main и настройка окружения

```bash
sudo mkdir -p /opt/spk-khoroshovo-1
sudo chown "$USER":"$USER" /opt/spk-khoroshovo-1
git clone --branch main --single-branch https://github.com/Inna7777777777/spk-khoroshovo-1.git /opt/spk-khoroshovo-1
cd /opt/spk-khoroshovo-1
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

## 4. Запуск PostgreSQL и восстановление БД

Поднимите только PostgreSQL:

```bash
docker compose -f deploy/docker-compose.prod.yml up -d postgres
docker compose -f deploy/docker-compose.prod.yml ps postgres
```

Создайте базу, если она ещё не создана, затем восстановите дамп. Образ PostgreSQL создаёт базу `spk` автоматически через `POSTGRES_DB=spk` при первом старте пустого тома.

Для новой пустой базы:

```bash
docker compose -f deploy/docker-compose.prod.yml exec -T postgres pg_restore --exit-on-error --no-owner --no-privileges -U spk -d spk < ~/spk-migration/spk.dump
```

Если дамп содержит уже созданную базу или служебные объекты, сначала изучите `pg_restore --list` и согласуйте восстановление; не запускайте повторный импорт поверх рабочей базы без резервной копии.

Если был создан `uploads-extra.tar.gz`, распакуйте его только в соответствующий каталог приложения после проверки содержимого. В актуальной схеме бинарное содержимое `DocumentVersion` находится в PostgreSQL, а каталог данных PostgreSQL хранится в именованном томе Compose `postgres_data` (фактическое имя обычно `spk-khoroshovo1_postgres_data`). Для переноса файлов БД используйте логический дамп, а не копирование работающего каталога PGDATA.

## 5. Миграции Prisma и запуск стека

```bash
docker compose -f deploy/docker-compose.prod.yml run --rm api pnpm --filter @spk/db exec prisma migrate deploy --schema prisma/schema.prisma
docker compose -f deploy/docker-compose.prod.yml up -d --build
docker compose -f deploy/docker-compose.prod.yml ps
docker compose -f deploy/docker-compose.prod.yml logs --tail=100 postgres api web caddy livekit mediamtx
```

Caddy получает домен из `APP_DOMAIN`. LiveKit доступен через `/livekit`; камеры MediaMTX — через `/cameras/hls/` и `/cameras/webrtc/`. Пустые `CAM_CENTRAL_RTSP_URL` и `CAM_FIRE_RTSP_URL` означают, что соответствующие MediaMTX paths ожидают publisher; сам сервис при этом должен оставаться запущенным. После подключения камер задайте RTSP URL в серверном `.env` и перезапустите MediaMTX:

```bash
docker compose -f deploy/docker-compose.prod.yml up -d --force-recreate mediamtx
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

- PostgreSQL: именованный Docker volume `postgres_data`; документы, загруженные через `/api/documents/upload`, сейчас хранятся в таблице `DocumentVersion.content` (BYTEA) и переносятся вместе с дампом БД.
- Caddy TLS-сертификаты и состояние: именованные volumes `caddy_data` и `caddy_config`.
- Конфигурация приложения: Git `main` плюс защищённый `.env`; реальные секреты в Git не добавляются.
- Если в старой инсталляции есть отдельные каталоги вложений, переносите их отдельным архивом, как описано в шаге 1.

Перед удалением старого сервера выполните контрольный вход и выборочное скачивание нескольких документов на новом VPS, сравните размеры и SHA-256, а также сохраните исходный дамп до завершения приёмки.
