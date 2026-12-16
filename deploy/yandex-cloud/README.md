# Yandex Cloud: Object Storage + Serverless Containers

Резервное размещение сайта и API в РФ. Инструкция рассчитана на запуск из корня репозитория Inna7777777777/spk-khoroshovo-1, ветка main.

## Бесплатные лимиты и возможная оплата

По опубликованным на 15.12.2026 условиям Yandex Cloud Serverless Containers ежемесячно бесплатно предоставляются первые 1 млн вызовов, 10 GB·h RAM и 5 vCPU·h. Отдельно в Yandex VPC указаны первые 100 GB исходящего трафика в месяц; для Object Storage действует собственная квота исходящего трафика 100 GB. Не считайте эти сетевые квоты дополнительным безусловным лимитом Serverless Containers: проверяйте фактические счётчики в биллинге своего облака. Лимиты общие для ресурсов, связанных с одним платёжным аккаунтом; после исчерпания бесплатного объёма включается тарификация. Это не безусловно бесплатный хостинг: контролируйте расход и настройте бюджет/уведомления.

Object Storage имеет отдельные ежемесячные бесплатные объёмы: 1 GB стандартного хранения, 10 000 PUT/POST/PATCH/LIST, 100 000 GET/HEAD/OPTIONS и первые 100 GB исходящего трафика. Превышение тарифицируется отдельно.

## 1. Статика в Object Storage

1. Установите и авторизуйте Yandex Cloud CLI (yc init), выберите cloud/folder и создайте бакет с уникальным именем.
2. Из корня репозитория соберите сайт:

   VITE_BASE_PATH=/ pnpm --filter @spk/web build

   Убедитесь, что apps/web/dist/index.html существует.
3. Создайте S3 access key для сервисного аккаунта с доступом к бакету. Ключи храните только локально/в секретном хранилище:

   export AWS_ACCESS_KEY_ID='<S3_ACCESS_KEY_ID>'
   export AWS_SECRET_ACCESS_KEY='<S3_SECRET_ACCESS_KEY>'
   export AWS_DEFAULT_REGION='ru-central1'
   export BUCKET='<уникальное-имя-бакета>'

4. Включите публичное чтение объектов в настройках бакета. Настройте website hosting и загрузите статику:

   aws s3api put-bucket-website --endpoint-url https://storage.yandexcloud.net --bucket "$BUCKET" --website-configuration '{"IndexDocument":{"Suffix":"index.html"}}'

   aws s3 sync apps/web/dist "s3://$BUCKET" --endpoint-url https://storage.yandexcloud.net --acl public-read

5. Адрес сайта: http://<BUCKET>.website.yandexcloud.net. Для HTTPS на собственном домене потребуется отдельная настройка сертификата и DNS. Website hosting требует публичного чтения объектов.

Обновление: повторите сборку и aws s3 sync. Не публикуйте .env, ключи или данные PostgreSQL.

## 2. API @spk/api в Serverless Containers

Dockerfile этой папки собирается из корня монорепозитория:

   docker build -f deploy/yandex-cloud/Dockerfile -t cr.yandex/<REGISTRY_ID>/spk-api:latest .
   docker push cr.yandex/<REGISTRY_ID>/spk-api:latest

Однократно создайте Container Registry, сервисный аккаунт с правами чтения registry и запуска Serverless Containers, а также serverless container. В консоли создайте revision из образа cr.yandex/<REGISTRY_ID>/spk-api:latest:

- CPU: начните с минимально достаточного значения, например 0.1 vCPU;
- RAM: 128 MB или больше по результатам проверки;
- timeout: 30–60 секунд;
- включите публичный доступ, если API принимает запросы сайта и webhook MAX;
- задайте PORT=8080, API_PORT=8080, API_HOST=0.0.0.0;
- задайте секретные переменные из таблицы ниже.

Перед первым запуском отдельно примените миграции из корня репозитория к внешней PostgreSQL:

   DATABASE_URL='<внешний PostgreSQL URL>' pnpm --filter @spk/db exec prisma migrate deploy --schema prisma/schema.prisma

Не запускайте миграции при каждом старте serverless-контейнера. Внешняя PostgreSQL должна разрешать сетевые подключения из окружения Yandex Cloud. Этот конфиг не создаёт PostgreSQL.

## 3. Переменные окружения API и сайта

Для сайта задайте `VITE_BASE_PATH=/`. Если API доступен через тот же HTTPS-домен по пути `/api`, используйте `VITE_USE_API=true`, `VITE_DATA_SOURCE=api`, `VITE_API_URL=/api`. Для Object Storage без reverse proxy используйте `VITE_USE_API=false`, `VITE_DATA_SOURCE=static`; в этом режиме авторизация не включается.

| Переменная | Назначение |
|---|---|
| DATABASE_URL | Внешняя PostgreSQL, включая SSL-параметры |
| JWT_SECRET | Подпись сессионного токена |
| APP_ORIGIN | URL возврата после ЕСИА и ссылка сайта в уведомлениях |
| PORT, API_PORT | Порт HTTP-сервера (PORT приоритетнее) |
| HOST, API_HOST | Адрес HTTP-сервера (HOST приоритетнее) |
| SPK_LAT, SPK_LON | Координаты погодного сервиса |
| LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL | Подключение к LiveKit |
| SPK_BANK_NAME, SPK_BANK_BIC, SPK_BANK_CORR_ACCOUNT, SPK_BANK_SETTLEMENT_ACCOUNT | Банковские реквизиты платёжного QR |
| CABINET_NOTIFY_URL | Endpoint уведомлений в кабинете |
| SMS_PROVIDER_URL, SMS_API_KEY | SMS-провайдер |
| SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM | SMTP-отправка |
| MAX_BOT_ENABLED, MAX_BOT_TOKEN, MAX_API_BASE_URL, MAX_WEBHOOK_SECRET | Бот и webhook MAX |
| VK_BOT_ENABLED, VK_GROUP_TOKEN, VK_API_VERSION, VK_CALLBACK_SECRET, VK_CONFIRMATION_CODE | Интеграция VK |
| TELEGRAM_BOT_ENABLED, TELEGRAM_BOT_TOKEN, TELEGRAM_API_BASE_URL, TELEGRAM_WEBHOOK_SECRET | Интеграция Telegram |
| WHATSAPP_ENABLED, WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_API_BASE_URL, WHATSAPP_WEBHOOK_VERIFY_TOKEN, WHATSAPP_APP_SECRET | WhatsApp Business Cloud API |
| ESIA_ENABLED, ESIA_ISSUER_URL, ESIA_CLIENT_ID, ESIA_REDIRECT_URI, ESIA_CERT_PATH, ESIA_KEY_PATH | Необязательная интеграция ЕСИА |

`VITE_BASE_PATH`, `VITE_USE_API`, `VITE_DATA_SOURCE` и `VITE_API_URL` — переменные сборки фронтенда, а не секреты API. `VITE_API_URL` задаёт API-префикс, например `/api`; PublicLanding добавляет к нему `/public`.

Секреты задавайте только в настройках revision/Secret Manager. Не помещайте их в Dockerfile, README, GitHub-коммиты или публичные логи. Корневой `.env.example` содержит имена переменных и пустые значения.

## 4. Архитектурные ограничения

- PostgreSQL подключается через внешний DATABASE_URL; этот набор конфигов не создаёт и не оплачивает базу.
- UDP-медиасервер LiveKit в Serverless Containers не запускается. Для него остаётся deploy/docker-compose.prod.yml с отдельным UDP-диапазоном.
- После деплоя проверьте /health, /ready, /api/public/landing и webhook MAX. /ready вернёт 503 при недоступной PostgreSQL.

## Официальная документация

- https://yandex.cloud/en/docs/billing/concepts/serverless-free-tier
- https://yandex.cloud/en/docs/serverless-containers/pricing
- https://yandex.cloud/en/docs/storage/concepts/hosting
- https://yandex.cloud/en/docs/storage/operations/hosting/setup
- https://yandex.cloud/en/docs/storage/pricing
