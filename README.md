# СПК «ХОРОШОВО-1»

Цифровая платформа и сайт СПК «ХОРОШОВО-1».

**Местоположение:** Московская область, Коломенский округ, вблизи с. Чанки и с. Нижнее Хорошово.

## Возможности

- **Публичная главная** — `apps/web/src/components/PublicLanding.tsx`: открытая информация о кооперативе, инфраструктуре, смете и собраниях. Предусмотрен режим крупного и контрастного отображения.
- **Внутренний портал** — авторизация и ролевые кабинеты, реестры, обращения, собрания, чат, погода и аудио-/видеозвонки на базе LiveKit.
- **Уведомления** — предусмотрен выбор каналов MAX, ВКонтакте, Telegram и WhatsApp; серверная логика интеграций находится в `apps/api/src/services/messengers.ts`.
- **Единый адаптер данных** — `VITE_DATA_SOURCE=static` использует базовые JSON из `apps/web/public/data/` и локальные overlay в IndexedDB с fallback на localStorage; `VITE_DATA_SOURCE=api` использует `/api` и защищённую JWT-cookie.
- **Документы** — проверка расширения, MIME-типа, размера до 15 МБ и SHA-256; серверные версии хранятся в PostgreSQL.
- **Журнал аудита** — операции `UPDATE`, `DELETE` и `TRUNCATE` для журнала блокируются на уровне PostgreSQL. Проверка неизменяемости включена в CI.

Публичная главная не должна выдавать неподтверждённые сведения за факты. Статусы инфраструктуры и финансовые показатели публикуются после подтверждения и подключения соответствующих данных.

## Структура монорепозитория

### Приложения

- `apps/web` — веб-интерфейс на React, Vite 6 и Ant Design; пакет `@spk/web`.
- `apps/api` — серверное API на TypeScript и Fastify; пакет `@spk/api`.

### Общие пакеты

- `packages/db` — Prisma Client, схема и миграции PostgreSQL; пакет `@spk/db`.
- `packages/audit` — журналирование аудита; пакет `@spk/audit`.
- `packages/auth` — общая логика аутентификации; пакет `@spk/auth`.
- `packages/config` — общая конфигурация; пакет `@spk/config`.
- `packages/contracts` — общие контракты; пакет `@spk/contracts`.
- `packages/permissions` — матрица разрешений и общие проверки; пакет `@spk/permissions`.

Рабочее пространство pnpm описано в `pnpm-workspace.yaml`, где подключены каталоги `apps/*` и `packages/*`. Задачи монорепозитория управляются через Turbo (`turbo.json`).

## Команды разработки и проверки

Требуются Node.js 22 и pnpm 9.15.0 (версия pnpm зафиксирована в корневом `package.json`).

Установка зависимостей:

```bash
pnpm install
```

Команды из корневого `package.json`:

```bash
pnpm dev
pnpm build
pnpm lint
pnpm db:format
pnpm db:validate
pnpm db:generate
```

Проверки и сборка приложений:

```bash
pnpm --filter @spk/api test
pnpm --filter @spk/api build
pnpm --filter @spk/web build
```

Команды пакета базы данных:

```bash
pnpm --filter @spk/db lint
pnpm --filter @spk/db seed
```

Запуск приложений в режиме разработки:

```bash
pnpm --filter @spk/api dev
pnpm --filter @spk/web dev
pnpm --filter @spk/api export:public-data
```

## Переменные серверного окружения

Минимальный набор для реального API:
- `RUNTIME_DATABASE_URL` — production API connection string for restricted role `spk_runtime` (Compose maps it internally to Prisma `DATABASE_URL`). Legacy `DATABASE_URL` remains a temporary compatibility fallback; migrations must use a separate `MIGRATOR_DATABASE_URL` / migration secret.
- `JWT_SECRET` — случайный секрет не короче 32 байт.
- `APP_ORIGIN` — публичный HTTPS origin сайта.
- `SEED_ADMIN_PHONE` и `SEED_ADMIN_PASSWORD` — первичная учётная запись; пароль не хранить в репозитории, минимум 12 символов.
- `SPK_LAT` и `SPK_LON` — координаты для погодного сервиса (при отсутствии используются проектные значения по умолчанию).
- `PORT` / `HOST` либо `API_PORT` / `API_HOST` — адрес прослушивания API.

Параметры сборки фронтенда задаются до `vite build`: сервер — `VITE_BASE_PATH=/ VITE_USE_API=true VITE_DATA_SOURCE=api VITE_API_URL=/api`; GitHub Pages — `VITE_BASE_PATH=/spk-khoroshovo-1/ VITE_USE_API=false VITE_DATA_SOURCE=static`. Секреты не должны иметь префикс `VITE_` и не должны попадать в клиентскую сборку.

## API и хранение документов

Новые защищённые операции:
- `GET /api/meetings` — собрания, повестка, результаты, кворум и отметка о собственном голосе.
- `POST /api/meetings/:meetingId/agenda/:agendaItemId/ballots` — голос `FOR`, `AGAINST` или `ABSTAIN`; повторный голос блокируется уникальным ограничением БД.
- `GET /api/meetings/:meetingId/agenda/:agendaItemId/results` — агрегированный результат голосования.
- `GET/POST /api/forum/topics` — темы и ответы на базе канала обсуждений.
- `GET /api/audit` — чтение журнала аудита без API изменения/удаления.
- `GET /api/documents`, `POST /api/documents/upload`, `GET /api/documents/:documentId/download` — реестр, проверенная загрузка и скачивание.

Миграция `20261217000000_document_upload_storage` добавляет в `DocumentVersion` бинарное содержимое и метаданные SHA-256. Файлы ограничены 15 МиБ и хранятся в PostgreSQL. Журнал аудита остаётся неизменяемым: SQL-триггеры и права на `UPDATE`, `DELETE`, `TRUNCATE` не ослаблялись.

## CI

GitHub Actions запускает проверки при push в `main`, при pull request и вручную через `workflow_dispatch`.

- **`.github/workflows/ci-build-check.yml`** — проверяет синтаксис production shell-скриптов и Docker Compose, собирает production-образы web/API, устанавливает Node.js 22 и pnpm 9.15.0, генерирует Prisma Client, выполняет workspace lint/type-check, сборку API, API unit tests, web unit tests и две сборки фронтенда (static и API). Отдельный job проверяет S3-совместимое хранилище на изолированном MinIO с SigV4, контрольными суммами, неизменяемостью и presigned GET.
- **`.github/workflows/ci-db-check.yml`** — запускает отдельный PostgreSQL 16, валидирует Prisma-схему, применяет все миграции только к этой временной CI-базе, сверяет inventory/checksums миграций, проверяет зашифрованный backup/restore, неизменяемость audit/consent и HTTP integration tests. Production DB jobs при обычной проверке пропускаются; CI не означает разрешение на production-миграции.

Результаты запусков доступны во вкладке **Actions** репозитория.


## Режимы запуска

### Единый адаптер данных и фактическое состояние Offline-first

Фронтенд использует один интерфейс `DataAdapter`; режим выбирается через `VITE_DATA_SOURCE` или runtime-конфигурацию. Это не два независимых приложения и не два параллельных API:

- **static**: публичные наборы читаются из обезличенных JSON в `apps/web/public/data/`; локальные изменения накладываются поверх базовых данных через IndexedDB (`spk-khoroshovo-data-v1`, object store `overlays`) с резервированием в `localStorage` под префиксом `spk-data-overlay:`.
- **api**: серверные данные и защищённые операции идут через `/api`; PostgreSQL остаётся источником подтверждённых данных. Локальные снимки и отдельные пользовательские настройки могут сохраняться в браузере, но это не универсальный кэш всех API-ответов и не очередь серверных команд.
- **общие механизмы**: `BroadcastChannel` и событие `storage` уведомляют другие вкладки; `liveSync` использует realtime push и polling как резервный канал обновления.
- **Service Worker**: регистрируется из `apps/web/src/main.tsx`, но текущий `apps/web/public/sw.js` — worker обновления, а не полноценный offline worker. Он очищает старые Cache Storage, не кэширует HTML, API или статические ресурсы и передаёт сетевые запросы дальше с `no-store`.

**Следовательно, текущая реализация не является единым Offline-first слоем.** При потере сети API-запросы завершаются ошибкой; долговечной очереди команд, фоновой синхронизации, общего кэша API-данных и автоматического разрешения конфликтов пока нет. Статический режим остаётся отдельным способом чтения базовых JSON и локального редактирования overlay, а не полноценной офлайн-копией серверной базы.

Целевой следующий этап: сохранить API как канонический источник, ввести версионированный локальный read-cache и outbox с идемпотентными командами, синхронизацию после восстановления сети, явную политику конфликтов и UI-состояния синхронизации. Платежи, юридически значимые голосования, смена полномочий и другие операции с повышенным риском не должны считаться выполненными до подтверждения сервера; локально можно хранить только безопасные черновики.

### 1. GitHub Pages — без собственного сервера

```bash
VITE_BASE_PATH=/spk-khoroshovo-1/ VITE_USE_API=false VITE_DATA_SOURCE=static pnpm --filter @spk/web build
```

Для обновления публичных данных редактируйте обезличенные JSON-файлы в `apps/web/public/data/*.json` и публикуйте коммит. Сервер, PostgreSQL и авторизация в этом режиме не используются; доступны публичная страница и демо-кабинеты. Изменения в демо-кабинете сохраняются локально в браузере. Доступны экспорт локальных данных в JSON и сброс локальных изменений; эти записи не отправляются на сервер и не являются официальными обращениями или результатами голосования.

### 2. Production VPS — рабочая серверная схема

Production-сборка использует переносимый Docker Compose-стек: web, Fastify API, PostgreSQL 16 и Caddy/nginx reverse proxy. Для фронтенда задаются `VITE_BASE_PATH=/`, `VITE_USE_API=true`, `VITE_DATA_SOURCE=api`, `VITE_API_URL=/api`. API и PostgreSQL работают на сервере; авторизация и кабинеты используют серверную БД и cookie-сессию. Конфигурация не требует Yandex Serverless или Object Storage.

Подробности подготовки и переноса на новый VPS: [runbook миграции](deploy/TIMEWEB-MIGRATION.md). Раздел [deploy/yandex-cloud](deploy/yandex-cloud/README.md) — отдельная историческая/альтернативная схема и не описывает текущий production VPS.

### 3. Локальная разработка — PostgreSQL 16

Создайте базу PostgreSQL 16 и заполните корневой `.env` по шаблону `.env.example`. Из корня монорепозитория:

```bash
pnpm install
pnpm --filter @spk/db exec prisma migrate deploy --schema prisma/schema.prisma
pnpm --filter @spk/db exec prisma db seed --schema prisma/schema.prisma
VITE_USE_API=true pnpm --filter @spk/api dev
VITE_USE_API=true pnpm --filter @spk/web dev
```

API использует `DATABASE_URL` и `JWT_SECRET`; веб-приложение обращается к API по `/api` или по `VITE_API_URL`. Для серверной сборки задайте `VITE_USE_API=true` и `VITE_DATA_SOURCE=api`; для GitHub Pages — `VITE_USE_API=false` и `VITE_DATA_SOURCE=static`. Экспорт обезличенных публичных JSON из PostgreSQL: `pnpm --filter @spk/api export:public-data` (скрипт не перезаписывает `accountingSummary`/`financialNotes` и сохраняет примечания сверки ГИР БО). Nginx reverse proxy из `deploy/nginx.conf` направляет `/api/` на `api:4000`, а неизвестные маршруты SPA — на `index.html`. Для публичных JSON-файлов оставьте `VITE_DATA_SOURCE=static`; для получения публичных данных через API задайте `VITE_DATA_SOURCE=api`.


## Публичные документы и администратор

Публичные файлы без серверной загрузки размещаются вручную в `apps/web/public/docs/`, а их метаданные — в массиве `documents` файла `apps/web/public/data/landing.json`. Путь в JSON указывается относительно `public/` (например, `docs/regulation.pdf`). В демо-кабинете файлы и метаданные хранятся локально в браузере и не отправляются на сервер; доступность зависит от объёма хранилища браузера.

Отдельная учётная запись администратора создаётся/назначается через `SEED_ADMIN_PHONE` и `SEED_ADMIN_PASSWORD` (не менее 12 символов) при выполнении `pnpm --filter @spk/db exec prisma db seed --schema prisma/schema.prisma`. Если телефон ещё не зарегистрирован, seed создаёт пользователя с этим паролем; если зарегистрирован — добавляет ему роль ADMIN, не меняя существующий пароль. Используйте отдельный номер/аккаунт администратора, чтобы не смешивать пароль с обычным кабинетом. Повторный seed безопасен: роль не дублируется. Вход выполняется телефоном и отдельным паролем на странице авторизации. Роль ADMIN уже включает все серверные полномочия и не выводится в публичный список демо-ролей. Не публикуйте пароль в репозитории и не присылайте его в чат.


## Интеграции 1С и Контур.Экстерн

В личном кабинете раздел **«Интеграции: 1С и Контур.Экстерн»** доступен ролям с разрешением `integrations:manage` (ADMIN, председатель, правление и бухгалтер). Все серверные импорты и синхронизации фиксируются в неизменяемом журнале аудита.

- Импорт смет из 1С поддерживает CSV, JSON и XLSX, проверяет расширение и MIME, ограничивает файл 15 МБ и рассчитывает SHA-256. Предпросмотр выполняется до подтверждения. Данные сметы сохраняются по паре `section + periodId`; другой период не перезаписывается.
- В локальной сборке `VITE_DATA_SOURCE=static` разбор и сохранение смет и журнала импорта выполняются только в браузере: IndexedDB с fallback на localStorage. На сервер и во внешние сервисы ничего не отправляется.
- В серверной сборке `VITE_DATA_SOURCE=api` файлы и метаданные сохраняются через `@spk/api` в PostgreSQL; SHA-256 и размер доступны в реестре документов.
- Статусы отчётности Контур.Экстерн читаются через серверный API. PDF-квитанции и протоколы можно загрузить вручную.
- Закрытый ключ КЭП не хранится на сервере и не запрашивается. Секреты интеграций не имеют префикса `VITE_` и не попадают в клиентский бандл.

Серверные переменные (пустые шаблоны находятся в `.env.example`):
- `ONEC_ODATA_URL`, `ONEC_USERNAME`, `ONEC_PASSWORD` — подключение к OData 1С.
- `KONTUR_API_URL`, `KONTUR_API_KEY`, `KONTUR_ORG_ID` — чтение статусов отчётности Контур.Экстерн.

Если переменные подключения не заданы, API возвращает статус `not_configured`; ручной импорт документов при этом остаётся доступен. Конкретные URL и контракт OData/Контур необходимо согласовать с используемыми конфигурациями и тарифом провайдера.


## Runbook Timeweb migration

Краткий чек-лист резервного копирования и переноса: [docs/TIMEWEB_MIGRATION.md](docs/TIMEWEB_MIGRATION.md). Полный runbook: [deploy/TIMEWEB-MIGRATION.md](deploy/TIMEWEB-MIGRATION.md). Ролевую модель PostgreSQL см. в [deploy/RUNBOOK-roles.md](deploy/RUNBOOK-roles.md).

Платформа переносится как универсальный Docker Compose-стек: web, API, Caddy/nginx и PostgreSQL. Yandex Serverless и Yandex-only API для этого не требуются.

### Подготовка нового VPS

1. Создай на Timeweb VPS с поддерживаемой Ubuntu LTS, Docker Engine и Docker Compose plugin. Подготовь каталог /opt/spk-khoroshovo-1 и пользователя развёртывания с доступом к Docker.
2. Разверни ту же версию репозитория через GitHub Actions environment vps. Секреты и переменные храни только в GitHub Environment и защищённом /opt/spk-khoroshovo-1/.env (права файла 600, каталог 700); .env не добавляй в Git.
3. До переключения DNS проверь PostgreSQL, свободное место, volumes, зашифрованную резервную копию и восстановление в изолированной БД. Перенеси PostgreSQL только через проверенный backup/restore. Миграции не запускай автоматически.
4. Перенеси приватный age identity отдельно от Git и отдельно от VPS. Проверь, что зашифрованные копии доступны и расшифровываются этим ключом.

### DNS и APP_ORIGIN

1. Заранее уменьши TTL DNS-записей. После проверки нового VPS измени A/AAAA записи домена на адрес Timeweb, дождись распространения DNS и проверь TLS.
2. Установи APP_ORIGIN=https://твой-домен в серверном env и в GitHub Environment variables для web build/deploy. Значение должно быть ровно одним origin: схема + hostname + необязательный порт, без пути, без завершающего слеша и без списка через запятую.
3. API разрешает credentialed CORS только для origin, строго совпадающего с APP_ORIGIN; Access-Control-Allow-Credentials остаётся true. CORS_ALLOWED_ORIGINS не расширяет этот список.
4. Проверь DATABASE_URL, JWT_SECRET, POSTGRES_PASSWORD, APP_ORIGIN, PORT/HOST и настройки Caddy/nginx. Секреты не должны попадать в VITE_* и клиентскую сборку.

### Проверка и откат

1. Обнови GitHub Environment SSH secrets/vars для нового VPS: host, user, port, private key и known_hosts. Не используй self-hosted runner и не включай Yandex Serverless.
2. После запуска проверь /api/health, /api/ready, /api/public/landing, вход, cookie-сессию, загрузку/скачивание документов и reverse proxy. В API-логах cookie/password/token/phone должны быть отредактированы.
3. Сохрани старый VPS и volumes без изменений до подтверждения нового узла. При проблеме верни DNS на старый IP. После успешного периода обнови TTL и зафиксируй результат переключения.

### Переменные резервного копирования

- BACKUP_AGE_RECIPIENT и BACKUP_AGE_IDENTITY — публичный recipient и приватный ключ восстановления; приватный identity обязательно сохрани в личном защищённом хранилище и отдельной резервной копии.
- BACKUP_S3_* — задавай только при наличии подтверждённых endpoint, bucket, region и credentials совместимого S3-хранилища. Не подставляй демонстрационные или вымышленные значения.
- Не выдумывай PDN_* и иные интеграционные значения. Миграции БД остаются под двойным гейтом ALLOW_PROD_DB_MUTATION=true и ручным APPLY_PRODUCTION_MIGRATIONS.
