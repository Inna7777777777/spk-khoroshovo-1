# Layero: резервный деплой в РФ

Layero предоставляет постоянный бесплатный тариф с измеряемыми лимитами, а не безлимитный сервер. Подключите GitHub-репозиторий Inna7777777777/spk-khoroshovo-1, production branch main, в панели Layero. Конфигурация layero.json находится в корне репозитория; её копия сохранена в этой папке.

## Сервисы

Корневая конфигурация описывает fullstack-проект с двумя частями:

- Статика @spk/web: сборка VITE_BASE_PATH=/ pnpm --filter @spk/web build, каталог публикации apps/web/dist.
- Node.js API @spk/api: сборка pnpm --filter @spk/api build, запуск node --import tsx src/index.ts. Fastify слушает 0.0.0.0 и использует платформенный PORT (резервно API_PORT).

При подключении репозитория оставьте корнем монорепозитория, не выбирайте apps/web или apps/api: workspace-пакеты должны быть доступны сборке. Для backend задайте DATABASE_URL как секретную переменную. PostgreSQL внешняя; Free не включает бесплатную общую базу. После подготовки базы примените миграции из доверенной среды:

   DATABASE_URL='<внешний PostgreSQL URL>' pnpm --filter @spk/db exec prisma migrate deploy --schema prisma/schema.prisma

## Бесплатный тариф и ограничения

По документации на 15.12.2026 Free включает до 5 проектов, 100 сборок за календарный месяц, до 300 000 запросов к сайтам, 15 GB трафика и 50 GB·h работы серверных приложений. Бесплатный Node runtime ограничен 0.25 CPU и 256 MB RAM; приложение засыпает после простоя, первый запрос может быть медленнее. Встроенная PostgreSQL на Free отсутствует, DATABASE_URL должен вести на внешнюю базу, оплачиваемую отдельно. После исчерпания лимитов новые сборки/запуски или доступность сайта могут быть ограничены до следующего периода. Следите за «Потреблением» в панели.

Серверы и раздача Layero находятся в РФ. Режим «засыпает при простое» подходит API, если допустим холодный старт. Не включайте платный Always On без отдельного решения о расходах.

## LiveKit

UDP-диапазон для медиатрафика LiveKit в бесплатном web runtime Layero не предоставляется. Не запускайте там LiveKit UDP. Для звонков используйте отдельный хост с UDP-портами и deploy/docker-compose.prod.yml.

## Подключение

1. Войдите в панель https://app.layero.ru/.
2. Создайте проект из GitHub-репозитория Inna7777777777/spk-khoroshovo-1, production branch main, root directory — корень репозитория.
3. Убедитесь, что в корне репозитория есть layero.json с layout fullstack.
4. Добавьте DATABASE_URL в backend environment как секрет. Другие секреты из .env.example добавляйте только при включении интеграций.
5. Проверьте логи сборки обеих частей, URL сайта, /health, /ready, /api/public/landing и webhook MAX.

Официальные ссылки: https://layero.ru/pricing, https://docs.layero.ru/billing/usage/, https://docs.layero.ru/runtime/modes, https://docs.layero.ru/deploys/layero-json/, https://docs.layero.ru/deploys/.
