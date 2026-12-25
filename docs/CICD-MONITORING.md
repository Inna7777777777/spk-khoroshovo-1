# Внешняя проверка доступности API

Workflow `.github/workflows/api-availability.yml` проверяет публичные endpoints с GitHub Actions:

- `GET /api/health`: HTTP 200 и JSON-поле `database: connected`.
- `GET /api/public/landing`: HTTP 200 без авторизации.

## Настройка

1. В Settings → Secrets and variables → Actions → Variables задайте `PRODUCTION_BASE_URL`, например `https://example.invalid` (без завершающего слеша).
2. Ручной запуск доступен через Actions → External API availability → Run workflow.
3. Периодический запуск каждые 30 минут выключен по умолчанию. Для включения задайте repository variable `ENABLE_EXTERNAL_API_MONITOR=true`.

Проверка не выполняет деплой, миграции, резервное копирование или запись в production.
Если GitHub Actions недоступен из-за лимитов, используйте уже установленный Prometheus/Blackbox мониторинг на сервере.
