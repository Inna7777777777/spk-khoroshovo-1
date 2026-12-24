# Перенос полного портала СПК «Хорошово-1» на Timeweb Cloud

Документ описывает перенос текущего Docker-стека без смены приложения и без привязки к Yandex Cloud. Не выполнять перенос поверх работающей базы: сначала резервная копия и проверка восстановления.

## Что переносится

- PostgreSQL 16: база, схема, данные и служебные записи.
- Файловое хранилище документов из Docker volume `app_storage`.
- Серверный `.env` (передавать только защищённым каналом; не коммитить).
- Docker Compose, Dockerfile, Caddyfile и конфигурация LiveKit/MediaMTX из репозитория.

Caddy-сертификаты можно выпустить заново на новом сервере. Не переносить секреты в `VITE_*`, Git или публичные runtime-config.

## Подготовка Timeweb

1. Создать VPS с Docker Engine и Docker Compose v2; рекомендуемый ресурсный минимум — 2 vCPU, 4 ГБ RAM, 40 ГБ NVMe.
2. Открыть TCP 80/443 и необходимые порты LiveKit/WebRTC, перечисленные в `deploy/README.md`.
3. Подготовить DNS для домена приложения. На время переноса TTL DNS желательно заранее уменьшить.
4. Клонировать тот же репозиторий и checkout-нуть проверенный релизный commit.
5. Перенести `.env` по защищённому каналу. Сверить `APP_DOMAIN`, `APP_ORIGIN`, `CORS_ALLOWED_ORIGINS`, `ACME_EMAIL`, `LIVEKIT_URL` и callback URL интеграций. Для same-origin `APP_ORIGIN` и CORS origin должны быть ровно `https://<домен>`.

## Резервная копия на старом VPS — только зашифрованный экспорт

Этот раздел — runbook, а не разрешение выполнять production-экспорт. До отдельного согласования не подключайся к production БД, не меняй режим приложения и не создавай архивы.

Перед экспортом:
1. Согласовать окно обслуживания и временно запретить новые записи в приложении на уровне прокси/приложения. PostgreSQL при этом остаётся запущенным. Не возобновлять записи на источнике после финального снимка, пока не завершён cutover или не согласован отдельный перенос изменений.
2. Read-only проверить Compose project, путь к `.env`, имя контейнера PostgreSQL и имя volume. Не предполагать, что старое имя volume подходит новому проекту.
3. Подготовить age public recipient и отдельно проверить, что private identity доступен для восстановления. Не класть identity рядом с архивами.
4. Создать закрытый рабочий каталог, задать `umask 077`, включить `set -o pipefail`. Не выводить значения секретов в терминал или CI logs.

Пример потокового экспорта PostgreSQL из контейнера PostgreSQL без записи открытого dump на диск:

```bash
set -Eeuo pipefail
umask 077
ENV_FILE=/secure/path/source.env
BACKUP_AGE_RECIPIENT='age1...' # только публичный recipient
install -d -m 700 backups
docker compose --env-file "$ENV_FILE" -f deploy/docker-compose.prod.yml exec -T postgres \
  sh -ec 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' \
  | age -r "$BACKUP_AGE_RECIPIENT" > backups/spk-postgres.dump.age
test -s backups/spk-postgres.dump.age
age --decrypt -i /secure/path/backup-age-identity.txt --output /dev/null backups/spk-postgres.dump.age
sha256sum backups/spk-postgres.dump.age > backups/SHA256SUMS
```

Для файлового volume используй точное имя, подтверждённое read-only проверкой. В стандартном Compose project `spk-khoroshovo1` имя обычно `spk-khoroshovo1_app_storage`, но перед выполнением его обязательно нужно сверить:

```bash
APP_STORAGE_VOLUME='spk-khoroshovo1_app_storage' # заменить только на проверенное имя
docker volume inspect "$APP_STORAGE_VOLUME" >/dev/null
docker run --rm -v "$APP_STORAGE_VOLUME:/data:ro" alpine:3.20 \
  tar -czf - -C /data . \
  | age -r "$BACKUP_AGE_RECIPIENT" > backups/spk-app-storage.tar.gz.age
test -s backups/spk-app-storage.tar.gz.age
age --decrypt -i /secure/path/backup-age-identity.txt --output /dev/null backups/spk-app-storage.tar.gz.age
sha256sum backups/spk-app-storage.tar.gz.age >> backups/SHA256SUMS
```

Если для переноса нужен серверный `.env`, зашифруй его отдельно тем же public recipient и проверь расшифровку:

```bash
age -r "$BACKUP_AGE_RECIPIENT" --output backups/spk-production.env.age "$ENV_FILE"
age --decrypt -i /secure/path/backup-age-identity.txt --output /dev/null backups/spk-production.env.age
sha256sum backups/spk-production.env.age >> backups/SHA256SUMS
```

Файлы передаются на планшет и в закрытое облачное хранилище только в зашифрованном виде. На целевом устройстве сверить `sha256sum --check SHA256SUMS`. Private age identity хранить отдельно, не загружать в GitHub, Google Drive или рядом с backup. Не создавать plaintext dump, plaintext tar или расшифрованную копию `.env` на общем диске.

Снимок PostgreSQL и файлового volume должен относиться к одному согласованному окну без пользовательских записей. После успешного восстановления проверить документы по размеру/SHA-256 и только затем разрешать записи на целевом сервере. Старый VPS и volumes не удалять до завершения приёмки.

## Восстановление на Timeweb

1. Скопировать зашифрованные файлы на новый VPS. Установить age, PostgreSQL 16 client tools и Docker Compose v2. Проверить контрольные суммы: `sha256sum --check SHA256SUMS`.
2. Восстановить серверный `.env` в закрытый файл с правами `0600`, расшифровывая непосредственно в защищённый путь. Не выводить его содержимое:
   ```bash
   umask 077
   age --decrypt -i /secure/path/backup-age-identity.txt \
     --output /secure/path/destination.env backups/spk-production.env.age
   chmod 600 /secure/path/destination.env
   ```
3. Запустить только PostgreSQL на целевом VPS: `docker compose --env-file /secure/path/destination.env -f deploy/docker-compose.prod.yml up -d postgres`. Дождаться healthy.
4. Восстановить dump только в пустую базу PostgreSQL 16:
   ```bash
   age --decrypt -i /secure/path/backup-age-identity.txt backups/spk-postgres.dump.age \
     | docker compose --env-file /secure/path/destination.env -f deploy/docker-compose.prod.yml exec -T postgres \
       sh -lc 'pg_restore --exit-on-error --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
   ```
   Не выполнять `pg_restore --clean` против существующей рабочей базы.
5. Создать/восстановить необходимые DB-роли и grants по действующей инструкции. Runtime-пользователь API не должен получать DDL-права; аудитные триггеры и запреты UPDATE/DELETE/TRUNCATE не изменять.
6. Восстановить файловый volume. Использовать точное имя volume, которое ожидает Compose project на целевом сервере:
   ```bash
   APP_STORAGE_VOLUME='spk-khoroshovo1_app_storage'
   docker volume create "$APP_STORAGE_VOLUME" >/dev/null
   age --decrypt -i /secure/path/backup-age-identity.txt backups/spk-app-storage.tar.gz.age \
     | docker run --rm -i -v "$APP_STORAGE_VOLUME:/data" alpine:3.20 \
       sh -ec 'tar -xzf - -C /data'
   ```
7. Сверить количество файлов; выборочно скачать документы через API и сравнить их SHA-256 с метаданными соответствующих версий в БД. Проверить серверный `.env`, права доступа и доменные параметры.
8. Запуск полного стека выполнять только после отдельного согласования: `docker compose --env-file /secure/path/destination.env -f deploy/docker-compose.prod.yml up -d --build`. Production Prisma migrations также требуют отдельного согласования; не запускать их автоматически в рамках restore.
9. Проверить `docker compose ps`, логи API/Caddy, затем `/api/health`, `/api/ready`, публичную главную, вход, скачивание и загрузку файлов.

## Переключение DNS и откат

1. До переключения DNS убедиться, что БД восстановлена, API healthy, Caddy получил сертификат и smoke-тесты прошли.
2. Переключить A/AAAA домена на Timeweb. Если домен меняется, обновить единый `APP_DOMAIN`, `APP_ORIGIN`, `CORS_ALLOWED_ORIGINS`, `LIVEKIT_URL` и внешние callback URL; пересобрать/перезапустить стек.
3. Сохранить старый VPS выключенным, но не удалять его и его volumes до завершения периода наблюдения и проверки резервных копий.
4. При проблеме вернуть DNS на старый VPS. Не запускать две активные копии API, одновременно записывающие в одну базу, если это не предусмотрено согласованной схемой dual-deploy.

## Критерии завершения

- [ ] PostgreSQL восстановлен и проверены контрольные записи/количество таблиц.
- [ ] Файлы документов восстановлены и доступны.
- [ ] `/health` отвечает 200; `/ready` отвечает 200 при доступной БД.
- [ ] Вход создаёт HttpOnly Secure SameSite=Lax cookie; защищённые маршруты без cookie возвращают 401.
- [ ] Публичные документы открываются без авторизации, приватные остаются закрытыми.
- [ ] Проверены смета, кабинеты, мобильная версия, камеры (если заданы реальные HTTPS URL) и звонки.
- [ ] Проверены аудитные триггеры и права runtime DB-роли.
- [ ] Сделана и проверена новая резервная копия уже на Timeweb.

Перенос не считается завершённым только по факту запуска контейнеров: требуется проверка восстановления и пользовательские smoke-тесты.
