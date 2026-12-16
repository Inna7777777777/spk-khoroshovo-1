# Регистрация webhook MAX для СПК «ХОРОШОВО-1»

1. Создайте бота в кабинете разработчика MAX и получите токен. В настройках бота укажите публичный HTTPS webhook:
   https://<API_HOST>/api/integrations/max/webhook
2. Подпишитесь на события bot_started, bot_stopped, dialog_removed и message_created. Первые три нужны для существующей добровольной привязки/отзыва; message_created — для команд жителей.
3. Сгенерируйте длинный случайный секрет webhook. Передайте его в MAX как секрет webhook и в API как MAX_WEBHOOK_SECRET; сервер сверяет заголовок X-Max-Bot-Api-Secret с constant-time comparison.
4. Задайте секретные переменные MAX_BOT_ENABLED=true, MAX_BOT_TOKEN, MAX_API_BASE_URL=https://platform-api.max.ru и MAX_WEBHOOK_SECRET. Не коммитьте реальные значения.
5. Проверьте команды /start, /help, /status, /budget, /links. Команды отвечают в чате MAX, если update содержит recipient.chat_id, иначе отправляется личный ответ по sender.user_id.
6. Привязка аккаунта работает через постоянное Prisma-хранилище: авторизованный пользователь вызывает POST /api/max/link-challenge, а полученный одноразовый payload передаётся в deep link бота. Событие bot_started атомарно потребляет challenge (срок действия — 10 минут) и сохраняет добровольную привязку. Повторное использование или истёкший payload отклоняется. События bot_stopped/dialog_removed отзывают связь. Примените миграции Prisma до запуска API. Привязка остаётся добровольной; уведомления отправляются только при активной связи с согласием.

Справка: https://dev.max.ru/docs-api/objects/Update и https://github.com/max-messenger-bot/max-bot-api-schemas
