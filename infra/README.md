# Вспомогательная инфраструктура

В этом каталоге находятся вспомогательные Compose-файлы и скрипты. **Он не является канонической production-сборкой всего сайта.**

## Канонический production-стек

Для промышленного VPS-развёртывания используй только:

- [`deploy/docker-compose.prod.yml`](../deploy/docker-compose.prod.yml) — полный стек web, API, PostgreSQL, Caddy, LiveKit и MediaMTX;
- [`deploy/Caddyfile`](../deploy/Caddyfile) — маршрутизация публичного сайта, API, видеосервисов и HTTPS;
- [`deploy/README.md`](../deploy/README.md) — актуальная архитектура, ручные deployment-ограничения, резервное копирование и эксплуатация;
- [`deploy/TIMEWEB-MIGRATION.md`](../deploy/TIMEWEB-MIGRATION.md) — runbook переноса VPS.

Не запускай production Compose, миграции, backup/restore или DNS-переключение без отдельного согласования.

## Файлы этого каталога

- `compose.postgres.yml` — отдельная локальная/development-служба PostgreSQL 16. Публикует порт только на loopback; не заменяет production Compose и не содержит web/API.
- `docker-compose.yml` — вспомогательный набор PostgreSQL, Redis, MinIO, LiveKit, coturn и Caddy. Он не собирает web/API; Caddy ожидает внешние upstream через переменные окружения. Не используй его как самостоятельный production deployment сайта.
- `backup/\` и `scripts/\` — вспомогательные операции. Любой запуск, затрагивающий production-данные, требует отдельного разрешения.

## Безопасность

- Не помещай секреты, production `.env`, пользовательские документы, дампы БД или персональные данные в Git.
- GitHub хранит исходный код, но не является backup production PostgreSQL или файлового хранилища.
- Успешные CI backup/restore тесты выполняются на одноразовой тестовой БД и не подтверждают сохранность production-данных.
