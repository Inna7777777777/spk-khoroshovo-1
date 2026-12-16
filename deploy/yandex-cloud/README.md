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

## 3. Переменные окружения API

| Переменная | Назначение |
|---|---|
| DATABASE_URL | Внешняя PostgreSQL, включая SSL-параметры провайдера |
| AUTH_JWT_SECRET | Секрет подписи сессий/токенов |
| JWT_SECRET | Совместимость с конфигурациями, использующими это имя |
| APP_ORIGIN | Публичный URL сайта |
| MAX_BOT_ENABLED | true, когда бот готов к работе |
| MAX_BOT_TOKEN | Токен бота MAX |
| MAX_API_BASE_URL | Доверенный HTTPS base URL Bot API MAX, например https://platform-api.max.ru |
| MAX_WEBHOOK_SECRET | Секрет проверки входящего webhook |
| API_HOST | 0.0.0.0 |
| PORT, API_PORT | Порт контейнера, 8080 |

Задайте секреты через настройки revision/Secret Manager. Не помещайте их в Dockerfile, README, GitHub-коммиты или публичные логи.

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
