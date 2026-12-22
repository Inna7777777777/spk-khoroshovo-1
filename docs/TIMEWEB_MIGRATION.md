# Перенос СПК «ХОРОШОВО-1» на Timeweb

Плановый перенос через несколько недель. Этот runbook не разрешает самостоятельный production deploy, миграции БД или переключение DNS. Все действия — после отдельного подтверждения владельца.

## 1. Подготовка

1. Создать VPS Timeweb на Ubuntu LTS (ориентир: 2 vCPU, 4 GiB RAM, 60–80 GB NVMe), установить Docker Engine и Compose plugin.
2. Создать deploy-пользователя и каталог `/opt/spk-khoroshovo-1`. Права на каталог с секретами — `0700`, на `.env` — `0600`.
3. Перенести универсальные Docker Compose-файлы, образы/commit, persistent volumes и Caddy либо nginx. Не использовать Yandex-only API.
4. Настроить GitHub Environment `vps` с SSH host/user/key/known_hosts. Не включать автоматическое развёртывание и не публиковать секреты в логах.
5. Сверить Compose service names и переменные с фактическим окружением. `APP_ORIGIN` — ровно origin нового сайта (схема + hostname + необязательный порт, без пути и завершающего слеша).

## 2. Резервное копирование старого VPS

Выполнить из каталога проекта в согласованное окно. Сначала проверить имя PostgreSQL-сервиса и переменные в локальном окружении; не предполагать их значения.

```bash
set -euo pipefail
cd /opt/spk-khoroshovo-1
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP="/opt/backups/spk-$STAMP"
mkdir -p "$BACKUP"
chmod 700 "$BACKUP"
# Сохранить frontend dist, если он присутствует.
if [ -d apps/web/dist ]; then tar -C apps/web -czf "$BACKUP/dist.tar.gz" dist; fi
# Заменить postgres на фактическое имя сервиса, сверенное с docker compose config.
docker compose exec -T postgres pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > "$BACKUP/database.dump"
test -s "$BACKUP/database.dump"
pg_restore --list "$BACKUP/database.dump" >/dev/null
sha256sum "$BACKUP"/* > "$BACKUP/SHA256SUMS"
```

Скопировать backup в отдельное защищённое хранилище и проверить checksum. Не сохранять `.env`, дампы и ключи в Git или общедоступные artifacts.

## 3. Восстановление на Timeweb

1. Развернуть ту же версию приложения и reverse proxy.
2. Создать целевую PostgreSQL БД и восстановить дамп в неё:

```bash
cat /secure/path/database.dump | docker compose exec -T postgres pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges
```

3. Проверить volumes, права файлов, TLS, proxy и соединение API с PostgreSQL.
4. Использовать `RUNTIME_DATABASE_URL` согласно runtime-конфигурации API; не переносить секреты в `VITE_*`.
5. Не выполнять `prisma migrate deploy` без отдельного одобрения и плана совместимости схемы.

## 4. Проверки до DNS

- `curl -fsS https://<домен>/api/health` и `/api/ready`.
- Проверить `/api/public/landing`, вход, сохранение cookie-сессии после reload, ролевые кабинеты, документы и вложения.
- Проверить CORS: разрешён только точный `APP_ORIGIN`; credentialed wildcard запрещён.
- Проверить редактирование журнала аудита и неизменность SQL-триггеров.
- Запустить существующую CI-проверку матрицы ролей (`check-roles), если скрипт определён в репозитории; не придумывать несуществующую команду.
- Проверить редактирование `spentRub`: только ACCOUNTANT и ADMIN; CHAIRMAN и BOARD не должны иметь write-доступ.
- Убедиться, что логи маскируют authorization, cookie, password, token, secret и phone.

## 5. DNS, наблюдение и откат

1. Заранее снизить DNS TTL и согласовать окно переключения.
2. После прохождения smoke-тестов изменить A/AAAA на IP Timeweb, дождаться DNS propagation и проверить TLS.
3. Старый VPS и его volumes сохранить без изменений на весь период наблюдения.
4. При сбое вернуть DNS на старый адрес; не удалять данные ни на одном узле.
5. Зафиксировать commit SHA, checksum backup, результаты тестов и дату переключения.

## 6. Запрещённые операции

Не выполнять `docker compose down -v`, `prisma migrate reset`, SQL `DROP`/`TRUNCATE`, очистку volumes, отключение audit-триггеров или ослабление серверной матрицы permissions. Не выдумывать финансовые суммы и даты собраний. Production deploy и миграции остаются за отдельным ручным подтверждением.
