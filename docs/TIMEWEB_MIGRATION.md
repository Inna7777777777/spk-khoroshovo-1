# Переезд СПК «Хорошово-1» на Timeweb

Этот документ — короткий чек-лист переноса универсального Docker Compose-стека. Полный технический runbook, включая восстановление файлового volume и сценарий отката, находится в [deploy/TIMEWEB-MIGRATION.md](../deploy/TIMEWEB-MIGRATION.md). Перед переносом обязательно сверить его с фактическим production Compose и текущим состоянием VPS.


## Минимальный firewall и защита SSH

Базовая политика UFW: deny incoming, allow outgoing; разрешить TCP 22, 80 и 443. Включить Fail2ban для jail `sshd`; SSH настроить только по ключам (`PasswordAuthentication no`, `KbdInteractiveAuthentication no`, `PermitRootLogin no`) после проверки отдельной ключевой сессии и `sshd -t`. Полные проверяемые команды приведены в [расширенном runbook](../deploy/TIMEWEB-MIGRATION.md#сетевой-периметр-ufw-и-ssh).

PostgreSQL, API и web не должны иметь host port mappings; только Caddy публикует HTTP(S). MinIO не входит в текущий production Compose. В текущем Compose отдельно публикуются LiveKit/WebRTC и MediaMTX media ports для звонков/камер — это сознательное исключение для медиатрафика, а не порты БД/API. Поэтому фактическое правило сейчас — 80/443 для web, плюс необходимые медиапорты. Не закрывать media ports без предварительного TURN/TLS design и теста звонков: это нарушит медиасвязь. Для строгого режима только 80/443 потребуется отдельная реализация TURN/TLS через 443 и проверка WebRTC перед удалением прямых публикаций.


## Архитектура

- Docker Compose: web, Fastify API, Caddy (или nginx), PostgreSQL 16, LiveKit/MediaMTX при включённых звонках/камерах.
- Данные PostgreSQL и загруженные документы переносятся отдельно от контейнеров.
- Конфигурация передаётся через защищённый серверный .env; секреты не хранятся в Git, frontend build args, VITE_* или runtime-config.json.
- В приложении нет обязательной зависимости от Yandex Cloud API. Yandex VM — только текущая площадка, Timeweb — целевая.

## Подготовка

1. Создать Timeweb VPS (рекомендуемо 2 vCPU, 4 GiB RAM, 60–80 GB NVMe), установить Ubuntu LTS, Docker Engine и Compose v2.
2. Создать отдельного deploy-пользователя; ограничить SSH, включить firewall и открыть только необходимые порты (80/443 и согласованные медиапорты LiveKit).
3. Подготовить домен и снизить DNS TTL заранее. Сверить APP_DOMAIN, APP_ORIGIN=https://домен, CORS_ALLOWED_ORIGINS, ACME_EMAIL, LIVEKIT_URL и callback URL интеграций.
4. Перенести .env защищённым каналом с правами 0600; не выводить его содержимое в логи и не коммитить.

## Резервная копия старого VPS

До любых изменений на старом сервере сохранить текущий frontend dist и PostgreSQL dump. Выполнять из каталога production Compose; сначала уточнить точные имена контейнеров, volumes и путь dist:

```bash
set -euo pipefail
BACKUP_DIR="/opt/spk-backups/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
# В production dist находится внутри nginx-контейнера web:
WEB_CONTAINER="$(docker compose -p spk-khoroshovo1 -f deploy/docker-compose.prod.yml ps -q web)"
test -n "$WEB_CONTAINER"
docker cp "$WEB_CONTAINER:/usr/share/nginx/html" "$BACKUP_DIR/dist"
tar -czf "$BACKUP_DIR/web-dist.tar.gz" -C "$BACKUP_DIR" dist
# Custom-format dump PostgreSQL 16:
docker compose -p spk-khoroshovo1 -f deploy/docker-compose.prod.yml exec -T postgres \
  sh -lc 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' \
  > "$BACKUP_DIR/database.dump"
test -s "$BACKUP_DIR/database.dump"
pg_restore --list "$BACKUP_DIR/database.dump" > "$BACKUP_DIR/restore-list.txt"
sha256sum "$BACKUP_DIR/web-dist.tar.gz" "$BACKUP_DIR/database.dump" > "$BACKUP_DIR/SHA256SUMS"
```

Путь к dist и compose project необходимо подтвердить на сервере до запуска команд. Не использовать pg_dump с URL, взятым из .env в командной строке или shell history. Архивы хранить вне web root и передавать по защищённому каналу. Дополнительно сделать архив volume app_storage и проверить его контрольные суммы.

## Разделение ролей PostgreSQL

Использовать уже имеющиеся скрипты:

- [setup-roles.sql](../deploy/sql/setup-roles.sql) — создаёт spk_migrator и spk_runtime, разделяет ownership/ACL и сохраняет запрет runtime-доступа к Prisma migration ledger.
- [check-roles.sql](../deploy/sql/check-roles.sql) — read-only проверка runtime ACL, audit triggers и отсутствия наследуемых привилегий.
- [RUNBOOK-roles.md](../deploy/RUNBOOK-roles.md) — полный порядок первого запуска и переключения.

Миграции выполняются только отдельной ролью spk_migrator; API подключается ограниченной runtime-ролью. До смены переменных проверить grants и убедиться, что spk_runtime не является членом spk_migrator. Не менять и не отключать audit-триггеры; не выполнять destructive migration. Пароль SEED_ADMIN_PASSWORD не должен оставаться в runtime .env.

## Восстановление и cutover

1. Поднять PostgreSQL 16 на Timeweb и восстановить dump только в подготовленную целевую БД. Не использовать pg_restore --clean против существующей базы.
2. Восстановить файловый volume документов и сверить число файлов/контрольные суммы.
3. Применить проверенные DB-role grants; выполнить deploy/sql/check-roles.sql. Не запускать миграции автоматически при старте API.
4. Запустить Compose, проверить health контейнеров, Caddy TLS и reverse proxy. Smoke-test: /health, /ready, /api/public/landing, login/session, 401 без cookie, документы, календарь и роли.
5. Только после успешного теста переключить DNS A/AAAA на Timeweb. Старый VPS и его volumes сохранить на период наблюдения; при проблеме вернуть DNS. Не допускать одновременной записи двух независимых production БД.

## Приёмка

- [ ] Dist, PostgreSQL dump и app_storage backup созданы и проверены.
- [ ] PostgreSQL 16 восстановлен; контрольные записи и число таблиц сверены.
- [ ] spk_runtime имеет только runtime-права; spk_migrator отделён.
- [ ] Audit-триггеры включены; runtime не может UPDATE/DELETE/TRUNCATE audit_logs.
- [ ] API healthy, TLS действителен, /health и /ready возвращают 200.
- [ ] Cookie-сессия сохраняется после обновления страницы; закрытые маршруты без сессии возвращают 401.
- [ ] Проверены документы, сметы, календарь и основные роли кабинетов.
- [ ] Создана новая резервная копия уже на Timeweb и проверена возможность восстановления.

Перенос не считается завершённым по одному факту успешного запуска контейнеров.

## Внешнее облачное хранилище резервных копий

Для backup используется отдельный файл `/opt/spk-khoroshovo-1/.env.backup` с правами `0600`; workflow создаёт его при первом запуске, извлекая `DATABASE_URL` из основного `.env`, и не перезаписывает уже заданные значения. S3-реквизиты выбираются автоматически: сначала `BACKUP_S3_*`, затем существующие `YC_S3_*` secrets и `vars.YC_BUCKET`; ручное дублирование ключей в новые secrets не требуется. Для Yandex по умолчанию используются endpoint `https://storage.yandexcloud.net` и region `ru-central1`. Все объекты резервных копий пишутся в отдельный префикс `db-backups/`, не в корень bucket со статикой. Файл также должен содержать существующие DATABASE_URL, BACKUP_AGE_RECIPIENT, BACKUP_AGE_IDENTITY и, при необходимости, BACKUP_RETENTION_DAYS; синхронизация пяти S3-параметров их не перезаписывает.

| Переменная | Yandex Object Storage |
|---|---|
| `BACKUP_S3_ENDPOINT` | `https://storage.yandexcloud.net` |
| `BACKUP_S3_REGION` | `ru-central1` |
| `BACKUP_S3_BUCKET` | имя заранее созданного закрытого bucket |
| `BACKUP_S3_ACCESS_KEY_ID` | static access key ID сервисного аккаунта |
| `BACKUP_S3_SECRET_ACCESS_KEY` | secret access key |

Сервисному аккаунту назначь минимальные права на список/чтение объектов, запись и удаление старых объектов для ротации. Не включай публичный доступ. Скрипт не передаёт `--acl`, `--sse` и параметры AWS server-side encryption: дамп шифруется локально через `age` до отправки. AWS CLI принудительно использует S3 path-style addressing, совместимый с HTTPS endpoint Yandex и bucket-именами с точками. Успешная выгрузка подтверждается повторным скачиванием и проверкой SHA-256, затем печатается `UPLOADED_TO_EXTERNAL_S3`. Loopback/local MinIO endpoint для production backup отклоняется.

Через три недели при переключении на S3 Timeweb замени эти же пять параметров одновременно в GitHub Environment `vps` и `/opt/spk-khoroshovo-1/.env.backup`: endpoint, region, bucket, access key ID и secret access key — на выданные Timeweb значения. Код и расписание менять не потребуется. Сначала выполни ручной backup и дождись проверки скачивания, checksum и isolated restore; старое хранилище пока не отключай.

Расписание: ежедневно в 02:30 UTC (05:30 МСК). Scheduled event запускает только job зашифрованного backup; миграции БД не запускаются.
