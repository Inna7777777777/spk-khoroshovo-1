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

Этот раздел — runbook, а не разрешение выполнять production-экспорт. До отдельного согласования не подключайся к production БД и не создавай архивы.

Перед экспортом:
1. Уточнить фактический Compose-файл, имя проекта и volume по read-only проверке.
2. Подготовить age public recipient для шифрования и проверить, что соответствующий private identity сохранён отдельно в безопасном месте.
3. Создать закрытый рабочий каталог и использовать `umask 077`. Не выводить секреты в терминал или CI logs.

Пример потокового экспорта PostgreSQL без записи открытого dump на диск:

```bash
umask 077
install -d -m 700 backups
pg_dump -Fc "$DATABASE_URL" | age -r "$BACKUP_AGE_RECIPIENT" > backups/spk-postgres.dump.age
test -s backups/spk-postgres.dump.age
age --decrypt --output /dev/null backups/spk-postgres.dump.age
sha256sum backups/spk-postgres.dump.age > backups/SHA256SUMS
```

Для файлового volume сначала установить точное имя volume. Архивировать и шифровать поток напрямую:

```bash
docker run --rm -v "$APP_STORAGE_VOLUME:/data:ro" alpine \
  tar -czf - -C /data . \
  | age -r "$BACKUP_AGE_RECIPIENT" > backups/spk-app-storage.tar.gz.age
test -s backups/spk-app-storage.tar.gz.age
age --decrypt --output /dev/null backups/spk-app-storage.tar.gz.age
sha256sum backups/spk-app-storage.tar.gz.age >> backups/SHA256SUMS
```

Файл `.env` тоже содержит секреты. Если он действительно нужен для переноса, передавать его только отдельно зашифрованным каналом или age-файлом. Не копировать открытый `.env` в общие папки, GitHub artifacts или обычный Google Drive. Private age identity хранить отдельно от зашифрованных файлов. Никогда не загружать identity вместе с backup.

Проверить SHA-256 полученных зашифрованных файлов на целевом устройстве. Сохранить две независимые копии зашифрованного комплекта (например, на планшете и в закрытом облачном хранилище). Удалять исходный VPS или его volumes можно только после успешного восстановления и проверки.

## Восстановление на Timeweb

1. Скопировать зашифрованные файлы и отдельно защищённый `.env` на новый VPS. Установить age и проверить контрольные суммы: `sha256sum -c SHA256SUMS`.
2. Запустить только PostgreSQL: `docker compose -f deploy/docker-compose.prod.yml up -d postgres`.
3. Дождаться healthy. Восстановить dump только в пустую базу PostgreSQL 16, подставив корректный URL/параметры подключения:
   ```bash
   age --decrypt -i /secure/path/backup-age-identity.txt backups/spk-postgres.dump.age \
     | docker compose -f deploy/docker-compose.prod.yml exec -T postgres \
       sh -lc 'pg_restore --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
   ```
   Не выполнять `pg_restore --clean` против существующей рабочей базы.
4. Создать/восстановить необходимые DB-роли и grants по действующей инструкции миграций. Runtime-пользователь API не должен получать DDL-права; аудитные триггеры и запреты UPDATE/DELETE/TRUNCATE не изменять.
5. Создать Docker volume для файлового хранилища и распаковать архив непосредственно в volume, не сохраняя расшифрованный архив на диске:
   ```bash
   docker volume create <новый-volume-app_storage>
   age --decrypt -i /secure/path/backup-age-identity.txt backups/spk-app-storage.tar.gz.age \
     | docker run --rm -i -v <новый-volume-app_storage>:/data alpine \
       sh -c 'tar -xzf - -C /data'
   ```
   В Compose подключить этот volume как `app_storage`; сверить количество файлов и контрольные суммы.
6. Проверить серверный `.env`, права доступа и доменные параметры. Запуск полного стека выполнять только после отдельного согласования: `docker compose -f deploy/docker-compose.prod.yml up -d --build`.
7. Проверить `docker compose ps`, логи API/Caddy, затем `/api/health`, `/api/ready`, публичную главную, вход, скачивание публичного документа и загрузку файла в кабинете.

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
