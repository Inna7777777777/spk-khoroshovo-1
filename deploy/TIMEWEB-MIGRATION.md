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

## Резервная копия на старом VPS

Выполнить из каталога репозитория. Сначала определить фактическое имя compose-файла и проекта; команды ниже используют production compose:

```bash
mkdir -p backups
docker compose -f deploy/docker-compose.prod.yml ps
docker compose -f deploy/docker-compose.prod.yml exec -T postgres sh -lc \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' \
  > backups/spk-postgres.dump
```

Проверить, что dump не пустой и команда завершилась с кодом 0. Для файлового хранилища определить фактическое имя volume:

```bash
docker volume ls
docker volume inspect <фактический-volume-app_storage>
docker run --rm \
  -v <фактический-volume-app_storage>:/data:ro \
  -v "$PWD/backups":/backup \
  alpine sh -c 'tar -czf /backup/spk-app-storage.tgz -C /data .'
```

Отдельно сохранить серверный `.env` в зашифрованном хранилище и записать SHA-256 резервных файлов. Не отправлять архивы и `.env` в GitHub.

## Восстановление на Timeweb

1. Скопировать dump, архив файлов и `.env` на новый VPS.
2. Запустить только PostgreSQL: `docker compose -f deploy/docker-compose.prod.yml up -d postgres`.
3. Дождаться healthy и восстановить dump только в пустую базу PostgreSQL 16:
   ```bash
   docker compose -f deploy/docker-compose.prod.yml exec -T postgres sh -lc \
     'pg_restore --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
     < backups/spk-postgres.dump
   ```
   Не выполнять `pg_restore --clean` против существующей рабочей базы.
4. Создать/восстановить необходимые DB-роли и grants по действующей инструкции миграций. Runtime-пользователь API не должен получать DDL-права; аудитные триггеры и запреты UPDATE/DELETE/TRUNCATE не изменять.
5. Создать Docker volume для файлового хранилища и распаковать архив в него:
   ```bash
   docker volume create <новый-volume-app_storage>
   docker run --rm \
     -v <новый-volume-app_storage>:/data \
     -v "$PWD/backups":/backup \
     alpine sh -c 'tar -xzf /backup/spk-app-storage.tgz -C /data'
   ```
   В Compose подключить этот volume как `app_storage`; сверить количество и контрольные суммы файлов.
6. Проверить `.env` и запустить полный стек: `docker compose -f deploy/docker-compose.prod.yml up -d --build`.
7. Проверить `docker compose ps`, логи API/Caddy, затем `/health`, `/ready`, публичную главную, вход, скачивание публичного документа и загрузку файла в кабинете.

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
