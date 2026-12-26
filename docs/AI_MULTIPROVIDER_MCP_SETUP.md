# Мульти-провайдерный ИИ и MCP для СПК «Хорошово-1»

## ИИ-провайдеры

Сервер использует один OpenAI-совместимый формат чата и два внешних провайдера:

| Провайдер | API base URL | Авторизация | Модель по умолчанию |
|---|---|---|---|
| Yandex AI Studio | `https://ai.api.cloud.yandex.net/v1` | `Authorization: Api-Key` + `OpenAI-Project: <folder-id>` | `gpt://<folder-id>/yandexgpt/latest` |
| DeepSeek | `https://api.deepseek.com` | `Authorization: Bearer` | `deepseek-chat` (template) |

Yandex использует официальный OpenAI-совместимый endpoint AI Studio. Не использовать `https://yandex.net` или `https://deepseek.com` как API base URL.

Серверные переменные:

- `AI_PRIMARY_PROVIDER=yandex` — основной провайдер; допустимы `yandex` и `deepseek`.
- `YANDEX_API_KEY`, `YANDEX_FOLDER_ID`, `YANDEX_MODEL_URI`.
- `DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL=deepseek-flash`.
- `AI_PROVIDER_TIMEOUT_MS=20000` — таймаут одного upstream-запроса.
- `AI_API_KEY`, `AI_MODEL`, `YANDEX_AI_API_KEY`, `YANDEX_AI_MODEL` поддерживаются как legacy aliases на время миграции.

Шаблоны сохраняют `DEEPSEEK_MODEL=deepseek-chat` согласно настройке проекта. Модель передаётся провайдеру без подмены; если DeepSeek отклонит её как недоступную/устаревшую, укажи в `DEEPSEEK_MODEL` действующий model ID, доступный аккаунту (например, текущую модель из каталога DeepSeek).

В режиме `auto` первым вызывается `AI_PRIMARY_PROVIDER`, затем второй провайдер. При сетевой ошибке, HTTP-ошибке, таймауте или пустом ответе выполняется fallback. Если оба провайдера не настроены/недоступны, пользователь получает контролируемый ответ без upstream-диагностики и секретов. Локальная Ollama и GigaChat остаются необязательными дополнительными fallback-провайдерами.

### Подключение

1. Создать API-ключ сервисного аккаунта Yandex Cloud AI Studio с ролью `ai.languageModels.user` и необходимым scope для вызова Foundation Models.
2. Указать ID каталога в `YANDEX_FOLDER_ID`.
3. Получить отдельный API-ключ DeepSeek и задать `DEEPSEEK_API_KEY`.
4. Заполнить секреты только в защищённом production environment / VPS `.env`. Не использовать префикс `VITE_`, не добавлять ключи в Git и не включать их в runtime-config или браузерный bundle.
5. Проверить каждый ключ отдельным запросом и затем проверить failover, временно блокируя доступ к primary provider только в staging.

Публичный гостевой ИИ использует автоматический режим. В личном кабинете можно выбрать Yandex или DeepSeek; при выборе конкретного провайдера запрос не переключается автоматически на другой, чтобы выбор пользователя был предсказуемым. Для автоматического резервирования выбирай «Автовыбор модели».

Пока в проекте нет отдельной модели настроек ИИ в админ-БД: приоритет задаётся серверной переменной `AI_PRIMARY_PROVIDER`. Не следует создавать миграцию ради дублирования этого значения без отдельного решения о необходимости UI-настройки.

## MCP endpoint

- URL: `https://<APP_DOMAIN>/api/mcp`
- Transport: официальный MCP TypeScript SDK, stateless Streamable HTTP.
- Методы: POST для JSON-RPC, GET для SSE-потока в рамках возможностей транспорта, DELETE для закрытия сессии.
- Авторизация: `Authorization: Bearer <MCP_AUTH_TOKEN>`.
- Требуется криптостойкий токен ровно 64 hex-символа (32 случайных байта). При пустом/невалидном токене endpoint отвечает `401`.
- Для MCP endpoint используется отдельный bearer token, не JWT-cookie портала.

Создать токен непосредственно на VPS:

```bash
openssl rand -hex 32
```

Сохранить его только в `/opt/spk-khoroshovo-1/.env` как `MCP_AUTH_TOKEN=<64-hex>`, выставить права файла `600`, не выводить содержимое файла в логи, CI, Git или чат. Перезапустить только API/reverse proxy после согласованного production deployment.

### Доступные инструменты

- `get_public_info` — опубликованные объявления, инфраструктура, официальные публичные контакты и документы, после серверной фильтрации.
- `get_meetings_status` — ближайшие собрания, вопросы повестки, количество голосов и расчётный статус кворума; без персональных данных голосовавших.
- `get_weather` — текущая погода и прогноз по `SPK_LAT` / `SPK_LON`.

Закрытые документы, персональные данные, частные переписки, реестр жителей, начисления и платёжные данные через MCP не предоставляются. Текущая схема БД не содержит отдельного реестра присутствия на собрании, поэтому MCP не выдаёт неподтверждённый юридический статус кворума.

### Reverse proxy

Caddy и Nginx проксируют `/api/mcp` на `api:4000`, передают `Authorization` и отключают буферизацию/включают низколатентную передачу для MCP streaming. Убедиться, что proxy не логирует bearer token.

### Проверка после установки

Без передачи токена в shell history или CI log выполнить локально на защищённой машине:

```bash
read -rsp 'MCP token: ' MCP_AUTH_TOKEN; echo
curl -sS -D - -o /tmp/mcp-initialize.json \
  -X POST 'https://<APP_DOMAIN>/api/mcp' \
  -H "Authorization: Bearer ${MCP_AUTH_TOKEN}" \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  --data '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"mcp-smoke-test","version":"1.0.0"}}}'
  unset MCP_AUTH_TOKEN
cat /tmp/mcp-initialize.json
rm -f /tmp/mcp-initialize.json
```

Ожидаемый результат: HTTP 200 и JSON-RPC result с `serverInfo.name=spk-khoroshovo-1-mcp`. Не сохранять вывод команды с заголовками авторизации в общедоступные логи.

## Важные замечания по данным и соответствию требованиям

- Внешние модели получают только текст вопроса и отфильтрованный публичный контекст. Не отправлять им закрытые документы, ПДн, историю частных чатов и финансовые реестры.
- Проверка на очевидные персональные данные — best-effort, не гарантия обнаружения всех ПДн. Перед реальной эксплуатацией проверить правовые основания, договоры с провайдерами, регион обработки, трансграничную передачу и применимость 152-ФЗ.
- Для MCP token и AI keys использовать отдельные секреты; не переиспользовать JWT_SECRET, пароль БД, CAPTCHA secret или API key пользователя.
- Production миграции для этих функций не нужны; текущая реализация читает существующие публичные таблицы и погоду.
