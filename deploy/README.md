# Публикация СПК «Хорошово-1»

Все GitHub Actions workflow ниже запускаются вручную через **Actions → нужный workflow → Run workflow**. Они не запускаются на обычный `push`. GitHub Pages остаётся существующим бесплатным вариантом.

## Выбор режима

| Режим | Площадка | Что публикуется | Ограничения / запуск |
|---|---|---|---|
| Бесплатно, без сервера | [GitHub Pages](https://inna7777777777.github.io/spk-khoroshovo-1/) | Статическая витрина из `apps/web/dist` | Уже работает; текущий `deploy-pages.yml` не изменён |
| Бесплатно, РФ без VPN | Yandex Cloud Free Tier | Статика в Object Storage; опционально API в Serverless Containers | `deploy-yandex-cloud.yml`; API требует отдельного ключа сервисного аккаунта и настройки контейнера |
| Бесплатно, РФ без VPN | Cloud.ru Evolution / Selectel / Timeweb Cloud S3 | Статическая витрина в S3-совместимом бакете | `deploy-s3-static.yml`; нужны endpoint, регион, бакет и S3-ключи |
| Бесплатно, РФ без VPN | Layero | Витрина + Node API по готовому `layero.json` | Подключить репозиторий в панели Layero; внешняя PostgreSQL оплачивается отдельно, LiveKit UDP не входит в бесплатный runtime |
| Платно, полный портал в РФ без VPN | Российский VPS | `@spk/web` + `@spk/api` + PostgreSQL 16 + LiveKit + Caddy/HTTPS | `deploy-vps.yml`; рекомендуемая стартовая конфигурация 2 vCPU / 4 ГБ RAM / 40 ГБ NVMe и домен `.ru` или `.рф` |

## Переменные и секреты GitHub Actions

Добавляйте их в **Settings → Secrets and variables → Actions**. Значения ключей, паролей и токенов храните только в Secrets. В репозиторий помещайте только имена переменных и инструкции.

### `deploy-yandex-cloud.yml`

**Repository variables:**
- `YC_BUCKET` — имя бакета Object Storage (обязательно).
- `YC_API_URL` — публичный URL API; если задан, frontend собирается с `VITE_USE_API=true` и `VITE_DATA_SOURCE=api`, иначе — со статическим источником.
- `YC_REGISTRY_ID`, `YC_CONTAINER_ID` — оба задаются для необязательной публикации API.
- `YC_FOLDER_ID` — folder ID для Serverless Containers (обязательно при публикации API).

**Repository secrets:**
- `YC_SA_KEY_ID`, `YC_SA_SECRET_KEY` — статический ключ Object Storage.
- `YC_SERVICE_ACCOUNT_KEY_JSON` — JSON-ключ сервисного аккаунта для Yandex Cloud CLI; требуется только для необязательного Serverless Container. Он не заменяет ключи Object Storage.

Бакет должен быть настроен для публичной раздачи сайта (или за CDN). API-контейнеру отдельно задаются необходимые переменные окружения и доступ к БД; публикация образа сама по себе не создаёт БД и не настраивает секреты приложения.

### `deploy-s3-static.yml`

**Repository variables:**
- `S3_DEPLOY_ENDPOINT` — полный HTTPS endpoint S3 API (например, endpoint выбранного российского провайдера).
- `S3_DEPLOY_REGION` — регион, требуемый провайдером.
- `S3_DEPLOY_BUCKET` — имя бакета.

**Repository secrets:**
- `S3_DEPLOY_KEY_ID`
- `S3_DEPLOY_SECRET_KEY`

Бакет и домен/CDN должны быть заранее настроены для публичной раздачи статических файлов.

### `deploy-vps.yml`

**Repository variables:**
- `VPS_USER` — SSH-пользователь на сервере.
- `VPS_PORT` — SSH-порт (необязательно; по умолчанию 22).
- `VPS_APP_DIR` — абсолютный каталог checkout на VPS.

**Repository secrets:**
- `VPS_HOST` — IP-адрес или DNS-имя VPS.
- `VPS_SSH_KEY` — приватный SSH-ключ пользователя деплоя.

**Однократная подготовка VPS:** установить Git с поддержкой SHA-256 object format, Docker Engine и Compose v2; создать `.env` в `VPS_APP_DIR` по образцу `.env.example`; указать домен, ACME email, PostgreSQL password, JWT secrets и LiveKit key/secret; направить DNS A/AAAA на VPS; открыть TCP 80/443/7881 и UDP 50000–50100. Workflow не создаёт DNS, домен, VPS или секреты и не копирует локальный `.env`. Проверка здоровья выполняется по `https://<APP_DOMAIN>/health`.

## Существующий Layero

Корневой `layero.json` уже описывает fullstack-сборку. Подключайте GitHub-репозиторий с корнем монорепозитория и production branch `main`; не создавайте параллельную конфигурацию. Бесплатный runtime ограничен ресурсами и засыпает после простоя; для звонков используйте VPS с UDP-доступом. См. [deploy/layero/README.md](./layero/README.md).

## Важные ограничения

- Ни один workflow не содержит реальных ключей, паролей или токенов.
- Yandex/S3 публикация витрины не равна развёртыванию полного портала с общей БД.
- Для VPS сохранность PostgreSQL и сертификатов обеспечивают именованные Docker volumes; настройте отдельные резервные копии.
- Статические демо-кабинеты не заменяют серверную авторизацию и проверку полномочий.

## Универсальный Docker-стек и runtime-конфигурация

Дополнительно доступны `compose.yaml`, `apps/api/Dockerfile` и `runtime-config.json.example`. Они не привязаны к Yandex Cloud: compose поднимает PostgreSQL 16, API и Nginx, а Nginx раздаёт предварительно собранный SPA и проксирует `/api/`.

Из корня репозитория:
1. `pnpm --filter @spk/web build`
2. Скопируй `deploy/runtime-config.json.example` в `apps/web/dist/runtime-config.json`.
3. Создай секретный `.env` (не коммить его), задай `POSTGRES_PASSWORD` и `JWT_SECRET`.
4. Из `deploy/`: `docker compose --env-file .env -f compose.yaml up -d --build`.

Для compose используй URL-безопасный пароль PostgreSQL (буквы/цифры/дефис/подчёркивание), поскольку он входит в `DATABASE_URL`. Перед эксплуатацией отдельно выполни `pnpm --filter @spk/db prisma migrate deploy` с корректным `DATABASE_URL`. Не запускай миграции автоматически при каждом старте контейнера.

Фронтенд сначала проверяет необязательный `/runtime-config.json`, затем использует безопасные build-time значения. Для GitHub Pages отсутствие runtime-файла означает static-режим; для VPS или Serverless Containers можно переключить тот же `dist` в API-режим и указать относительный `/api` либо публичный HTTPS API URL. Runtime-файл содержит только публичные параметры, никогда не секреты.