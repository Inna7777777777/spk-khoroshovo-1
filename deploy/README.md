# Публикация СПК «Хорошово-1»

GitHub Pages и зеркала публикуются отдельным workflow. Полный VPS-стек можно выгружать автоматически при push в main или вручную через **Actions → Deploy full stack to Russian VPS → Run workflow**.


## Переезд между VPS-провайдерами

Для переноса полного Docker-стека с Yandex Compute на Timeweb Cloud используйте [пошаговый runbook](./TIMEWEB-MIGRATION.md). Он включает резервное копирование PostgreSQL и файлового volume, восстановление, проверку DB-ролей, переключение DNS и сценарий отката. Секреты и production `.env` в репозиторий не помещать.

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
- `VPS_PORT` — SSH-порт (необязательно; по умолчанию 22).
- `VPS_APP_DIR` — абсолютный каталог checkout на VPS.

**Repository secrets:**
- `VPS_HOST` — IP-адрес или DNS-имя VPS.
- `VPS_USER` — SSH-пользователь на сервере (например, `deploy`).
- `VPS_SSH_KEY` — приватный SSH-ключ пользователя деплоя.

**Однократная подготовка VPS:** установить Git с поддержкой SHA-256 object format, Docker Engine и Compose v2; создать `.env` в `VPS_APP_DIR` по образцу `.env.example`; указать домен, ACME email, PostgreSQL password, JWT secrets и LiveKit key/secret; направить DNS A/AAAA на VPS; открыть TCP 80/443/7881 и UDP 50000–50100. Workflow не создаёт DNS, домен, VPS или секреты и не копирует локальный `.env`. Проверка здоровья выполняется по `https://<APP_DOMAIN>/health`.
**Способы запуска VPS-деплоя**
- **Автоматически:** каждый push в main запускает `.github/workflows/deploy-vps.yml`. Concurrency-группа `deploy-vps-main` не допускает наложения двух деплоев; ожидающий запуск не отменяет выполняющийся.
- **Вручную:** открой **Actions → Deploy full stack to Russian VPS → Run workflow** и запусти workflow для ветки `main`. Шаги и порядок развёртывания те же.

В `.env` замени все вхождения `<APP_DOMAIN>` на реальный домен, направленный на VPS в Timeweb Cloud (без `https://` в значении `APP_DOMAIN`). После этого проверь `APP_ORIGIN`, `CORS_ALLOWED_ORIGINS`, `API_DOMAIN`, `ACME_EMAIL` и HTTPS callback. Для CORS указываются только origins без пути; для VPS это `https://<твой-домен>`. Не оставляй угловые скобки в рабочем `.env`.

### Режимы онлайн-эквайринга

Переключение выполняется одной переменной `ACQUIRING_PROVIDER`; значения секретов задаются только в серверном `.env`:

| Значение | Режим | Настройки |
|---|---|---|
| пустое (`ACQUIRING_PROVIDER=`) | Без онлайн-эквайринга: резервный QR по реквизитам РСХБ и ручной импорт выписки 1С | Дополнительные ключи не нужны |
| `mock` | Локальная/тестовая проверка полного цикла | `ACQUIRING_MOCK_WEBHOOK_SECRET` |
| `rshb` | Боевой или тестовый шлюз АО «Россельхозбанк» | Все `RSHB_ACQUIRING_*`: URL шлюза, логин/пароль или токен, return/fail/callback URL, пути API, фискальная проверка и webhook secret |
| `yookassa` | YooKassa | `YOOKASSA_SHOP_ID`, `YOOKASSA_SECRET_KEY`, `YOOKASSA_RETURN_URL` |
| `tkassa` | Т-Банк / Т-Касса | `TKASSA_TERMINAL_KEY`, `TKASSA_PASSWORD`, `TKASSA_SUCCESS_URL`, `TKASSA_FAIL_URL` |
| `cloudpayments` | CloudPayments | `CLOUDPAYMENTS_PUBLIC_ID`, `CLOUDPAYMENTS_API_SECRET` |

Для YooKassa и Т-Кассы return/success/fail URL в примере направлены на основной домен VPS через APP_DOMAIN. У RSHB callback должен быть публичным HTTPS endpoint сервера: `https://<APP_DOMAIN>/api/payments/provider/webhook`. Сначала сохрани изменения `.env`, затем выполни новый деплой. Не помещай секреты эквайринга в `VITE_*`, runtime-config или Git.

## Существующий Layero

Корневой `layero.json` уже описывает fullstack-сборку. Подключайте GitHub-репозиторий с корнем монорепозитория и production branch `main`; не создавайте параллельную конфигурацию. Бесплатный runtime ограничен ресурсами и засыпает после простоя; для звонков используйте VPS с UDP-доступом. См. [deploy/layero/README.md](./layero/README.md).

## Важные ограничения

- Ни один workflow не содержит реальных ключей, паролей или токенов.
- Yandex/S3 публикация витрины не равна развёртыванию полного портала с общей БД.
- Для VPS сохранность PostgreSQL и сертификатов обеспечивают именованные Docker volumes; настройте отдельные резервные копии.
- Статические демо-кабинеты не заменяют серверную авторизацию и проверку полномочий.

## Универсальный Docker-стек и runtime-конфигурация

Доступны `docker-compose.yml`, `Dockerfile` и `runtime-config.json.example`. Они не привязаны к Yandex Cloud: compose поднимает PostgreSQL 16, API и Nginx, а Nginx раздаёт предварительно собранный SPA и проксирует `/api/`.

Из корня репозитория:
1. `pnpm --filter @spk/web build`
2. Скопируй `deploy/runtime-config.json.example` в `apps/web/dist/runtime-config.json`.
3. Создай секретный `.env` (не коммить его), задай `POSTGRES_PASSWORD` и `JWT_SECRET`.
4. Из `deploy/`: `docker compose --env-file .env -f docker-compose.yml up -d --build`.

Для compose используй URL-безопасный пароль PostgreSQL (буквы/цифры/дефис/подчёркивание), поскольку он входит в `DATABASE_URL`. Перед эксплуатацией отдельно выполни `pnpm --filter @spk/db prisma migrate deploy` с корректным `DATABASE_URL`. Не запускай миграции автоматически при каждом старте контейнера.

Фронтенд сначала проверяет необязательный `/runtime-config.json`, затем использует безопасные build-time значения. Для GitHub Pages отсутствие runtime-файла означает static-режим; для VPS или Serverless Containers можно переключить тот же `dist` в API-режим и указать относительный `/api` либо публичный HTTPS API URL. Runtime-файл содержит только публичные параметры, никогда не секреты.

## Опциональные зеркала при push в `main`

Workflow `.github/workflows/deploy-pages.yml` сохраняет обычную публикацию GitHub Pages. После неё он может дополнительно отправить тот же собранный `apps/web/dist` в российские зеркала. Оба шага выполняются **только для push в `refs/heads/main`**; на pull request они не запускаются. Если обязательные настройки конкретного зеркала не заданы, его шаг завершается успешно с сообщением о пропуске.

### 1. Yandex Object Storage

Открой **Settings → Secrets and variables → Actions** и добавь:

**Repository variable**
- `YC_BUCKET_NAME` — имя заранее созданного бакета.

**Repository secrets**
- `YC_SA_KEY_ID` — идентификатор статического ключа сервисного аккаунта.
- `YC_SA_SECRET_KEY` — секрет статического ключа.

Ключ должен иметь права записи в выбранный бакет. Публикация использует S3 endpoint `https://storage.yandexcloud.net` и регион `ru-central1`. Синхронизация исключает `runtime-config.json`, поэтому ранее загруженная runtime-конфигурация не затирается.

### 2. GitFlic

Добавь в **Settings → Secrets and variables → Actions → Secrets**:

- `GITFLIC_REMOTE_URL` — Git HTTPS URL репозитория GitFlic, без токена/пароля в самом URL.
- `GITFLIC_TOKEN` — персональный токен GitFlic с правом записи в репозиторий.

Workflow передаёт токен Git через HTTP-заголовок из переменной окружения; он не помещается в URL и не выводится в команды/логи. Ветка GitFlic обновляется из GitHub `main`; перед отправкой история преобразуется в SHA-1 формат для совместимости Git-хостинга, содержимое файлов не меняется. Для GitFlic Pages подключи этот репозиторий и используй корневой `.gitflic-ci.yaml`: pipeline собирает `apps/web/dist` и публикует содержимое как Pages artifact.

### 3. Переключение сайта со `static` на `api`

`runtime-config.json` — публичный runtime-файл, не секрет. Создай его вне Git-репозитория (не коммить токены, пароли, приватные ключи или JWT secrets) с параметрами API, например:

```json
{
  "dataSource": "api",
  "apiUrl": "https://api.example.ru/api",
  "captchaProvider": "hmac",
  "esiaOptional": true
}
```

Замени `https://api.example.ru/api` на реальный публичный HTTPS URL своего API. Затем загрузи файл **отдельной операцией** в корень бакета Yandex под точным ключом `runtime-config.json` (Object Storage Console → бакет → Upload) или командой AWS CLI:

```sh
aws s3 cp ./runtime-config.json s3://ИМЯ_БАКЕТА/runtime-config.json \
  --endpoint-url https://storage.yandexcloud.net \
  --region ru-central1 \
  --content-type application/json
```

Для GitFlic Pages положи тот же публичный JSON в CI/CD variable `RUNTIME_CONFIG_JSON` (не secret) и добавь его создание в Pages pipeline перед публикацией, например `printf '%s' "$RUNTIME_CONFIG_JSON" > public/runtime-config.json`, если проект GitFlic Pages раздаёт каталог `public`. Не храни runtime-файл с персональными данными или серверными секретами.

После переключения проверь, что `/runtime-config.json` доступен по HTTPS, `apiUrl` ведёт на работающий API, а сервер разрешает запросы с origin сайта (CORS). Отсутствие файла оставляет прежний режим `static`.


## Единая интерактивная настройка зеркал

Из корня репозитория запусти:

```sh
bash deploy/bootstrap-all.sh
```

Для переключения на общий API-режим сразу при настройке:

```sh
bash deploy/bootstrap-all.sh --mode api --api-url https://api.example.ru/api
```

Нужны авторизованные CLI `yc` (Yandex Cloud), `gh` (GitHub CLI), а также `jq`, `curl` и AWS CLI. До запуска настрой профиль `yc` и авторизуй `gh` с правами на управление бакетом/IAM и GitHub Actions Variables/Secrets в репозитории. Скрипт запросит folder ID и имя бакета (по умолчанию `spk-khoroshovo-1-web`), создаст/проверит бакет, настроит website index/error на `index.html`, назначит сервисному аккаунту роль `storage.uploader` непосредственно на бакет через IAM API, выпустит статический ключ и передаст значения в GitHub Variables/Secrets. Секретный ключ не печатается; при повторном запуске выпускается новый ключ и обновляются GitHub Secrets.

GitFlic настраивается по желанию: введи HTTPS remote URL и токен в скрытом приглашении; пустой URL пропускает шаг. Не вставляй токен в URL.

Скрипт создаёт временный публичный `runtime-config.json` (без серверных секретов). В обоих режимах он отдельно загружает его в корень бакета, не затрагивая обычную синхронизацию статики; в режиме `static` файл явно фиксирует статический источник. Для режима `api` API URL должен быть публичным HTTPS адресом. Затем скрипт запускает `deploy-pages.yml` на `main`. После запуска проверь workflow в GitHub Actions, доступность `/runtime-config.json` и здоровье API:

```sh
curl -fsS https://<API_HOST>/api/health
curl -fsS https://<SITE_HOST>/runtime-config.json
```

Скрипт не разворачивает сам API/VPS, не создаёт домен/DNS/БД и не настраивает CORS; эти компоненты должны быть готовы заранее. Права и параметры команд Yandex Cloud зависят от установленной версии `yc`; при ошибке CLI остановится, не продолжая настройку GitHub.


## Первичная подготовка Ubuntu 24.04 в Yandex Cloud

Создай ВМ с Ubuntu 24.04 и публичным IP. Подключись под пользователем с sudo и запусти одноразовую идемпотентную подготовку (домен передаётся первым аргументом):

```sh
sudo bash deploy/bootstrap-yandex-vm.sh api.example.ru
# или из каталога репозитория:
sudo APP_DOMAIN=api.example.ru bash deploy/bootstrap-yandex-vm.sh
```

Скрипт установит Docker Engine/Compose v2 и необходимые утилиты, создаст пользователя `deploy`, подготовит SSH-доступ для GitHub Actions, получит `main` в `/opt/spk-khoroshovo-1` и создаст `.env` из `.env.example`, только если файла ещё нет. При первом запуске включается безопасный тестовый режим `ACQUIRING_PROVIDER=mock` с отдельным случайным webhook secret. Существующий `.env` не перезаписывается. После запуска открой в Security Group входящие TCP 22, 80 и 443 и добавь в GitHub Actions: Secrets `VPS_HOST`, `VPS_USER=deploy`, `VPS_SSH_KEY`; Variable `VPS_APP_DIR=/opt/spk-khoroshovo-1`. Публичный ключ уже добавлен в `authorized_keys`. Приватный ключ находится на ВМ в `/home/deploy/.ssh/id_ed25519_github_actions`; забери его непосредственно по SSH и сохрани только в GitHub Secret, не в репозитории. После добавления секретов запусти workflow **Deploy full stack to Russian VPS** вручную.

### Переключение mock → РСХБ

До получения от банка production/test URL шлюза, логина/пароля или токена, а также требований к callback и фискализации оставь `ACQUIRING_PROVIDER=mock`. После получения доступов внеси их только в серверный `/opt/spk-khoroshovo-1/.env`: заполни соответствующие `RSHB_ACQUIRING_*` поля, проверь публичный HTTPS callback `https://<APP_DOMAIN>/api/payments/provider/webhook`, return/fail URL и требования банка, затем измени `ACQUIRING_PROVIDER=rshb`. Не помещай банковские секреты в GitHub Variables, `VITE_*`, runtime-config или репозиторий. Перезапусти VPS deploy workflow, чтобы применить настройки.


## LiveKit, камеры ворот и статус модулей

Для звонков задай в серверном `.env` непустые `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` (не короче 32 байт) и публичный WebSocket URL вида `wss://<APP_DOMAIN>/livekit`. Compose передаёт эти три значения в API и LiveKit; секреты не попадают в VITE-переменные. Caddy автоматически проксирует WebSocket-запросы `/livekit/*` к `livekit:7880`. Для медиатрафика LiveKit открой TCP 7881 и UDP 50000–50100.

Для RTSP-камер укажи в том же серверном `.env`:
- `CAM_CENTRAL_RTSP_URL=rtsp://...` — источник Центральных ворот;
- `CAM_FIRE_RTSP_URL=rtsp://...` — источник Пожарных ворот.

Логины и пароли RTSP остаются только в серверном `.env`. Сервис MediaMTX публикует HLS по адресам `https://<APP_DOMAIN>/cameras/hls/central/index.m3u8` и `https://<APP_DOMAIN>/cameras/hls/fire/index.m3u8`; WebRTC-плееры доступны через `https://<APP_DOMAIN>/cameras/webrtc/central/` и `.../fire/`. Для WebRTC открой UDP/TCP 8189. Если камера пока не подключена, соответствующий путь MediaMTX ожидает публикацию. В админском кабинете в блоке «Камеры Центральных и Пожарных ворот» можно сохранить публичный HTTPS URL HLS или WebRTC для каждой камеры; эти URL хранятся в `PublicLandingSection.gateCameras`.

В разделе «Интеграции» показываются только безопасные статусы модулей и перечень отсутствующих имён переменных `.env`; значения секретов никогда не возвращаются. Публичные ссылки MAX, WhatsApp, VK и Telegram редактируются отдельно от токенов ботов. Сметы загружаются там же после выбора типа сметы и периода: 2025–2026 (12 месяцев) или 2026–2027 (17 месяцев). Файл проходит предпросмотр и проверку SHA-256 до сохранения; фактические расходы не подставляются автоматически.
