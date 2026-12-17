# Сборка и публикация публичного сайта СПК «ХОРОШОВО-1»

## Требования

- Node.js 22
- pnpm 9.15.0
- Команды выполняются из корня монорепозитория.

## Проверка и локальная сборка

```bash
pnpm install
pnpm --filter @spk/db exec prisma generate --schema prisma/schema.prisma
pnpm --filter @spk/web test:unit
pnpm --filter @spk/web build
```

Обычная production-сборка по умолчанию использует статические JSON-данные и не требует API:

```bash
pnpm --filter @spk/web build
```

Явно задать режим и корневой путь можно так:

```bash
VITE_DATA_SOURCE=static VITE_BASE_PATH=/ pnpm --filter @spk/web build
```

Готовый статический сайт находится в `apps/web/dist/`. Каталог очищается перед каждой сборкой. В нём есть `index.html`, `assets/`, `data/` и `images/`; загружать нужно всё содержимое каталога, сохраняя структуру.

## GitHub Pages

Публикация автоматическая при push в `main` через `.github/workflows/deploy-pages.yml`.

1. В GitHub открой Settings → Pages.
2. В разделе Build and deployment выбери **GitHub Actions**.
3. Отправь изменения в `main` и дождись успешного workflow Deploy web to GitHub Pages.
4. Сайт будет доступен по адресу репозитория.

Workflow собирает приложение с `VITE_BASE_PATH=/spk-khoroshovo-1/`, включает статический источник данных и публикует `apps/web/dist`.

## Yandex Cloud Object Storage + CDN

Для домена в корне сайта:

```bash
VITE_DATA_SOURCE=static VITE_BASE_PATH=/ VITE_SITE_URL=https://example.ru pnpm --filter @spk/web build
```

Для размещения в подпапке:

```bash
VITE_DATA_SOURCE=static VITE_BASE_PATH=./ VITE_SITE_URL=https://example.ru pnpm --filter @spk/web build
```

1. Создай бакет в Yandex Cloud Object Storage; для собственного домена имя бакета должно совпадать с доменом.
2. В настройках доступа включи публичное чтение объектов и списка объектов (Read objects / Read object list: For all), как требует режим статического веб-сайта.
3. Загрузи **содержимое** `apps/web/dist/` в корень бакета (или соответствующий префикс).
4. В Settings → Website включи Hosting, укажи `index.html` как Home page и `index.html` как Error page для SPA fallback.
5. Подключи CDN к бакету с включённым Use bucket site, настрой HTTPS-сертификат и DNS.
6. Установи правильный MIME type для `.js`, `.css`, `.json`, `.webp`, `.png`, `.svg`; для `index.html` используй короткое кеширование или revalidate.
7. После новой загрузки очисти CDN-кеш для `index.html`.

Статическая версия не требует Node.js или API-сервера. Если нужны авторизация, кабинеты, отправка обращений и синхронизация данных, отдельно разверни Fastify API и PostgreSQL, затем собирай веб-клиент с `VITE_DATA_SOURCE=api` и `VITE_API_URL=https://api.example.ru/api`.

## Обычный веб-хостинг

Собери с `VITE_BASE_PATH=/` для корня домена (или `./` для подпапки), затем загрузи всё содержимое `apps/web/dist/` в web-root через SFTP/FTP/панель хостинга. Настрой отдачу `index.html` для корня. Клиентские разделы публичного сайта используют якоря и не требуют SPA rewrite. Для защищённых API-функций нужен отдельно доступный Fastify API.

## Yandex Disk

Yandex Disk подходит для хранения и раздачи файлов, но не является полноценным веб-хостингом статического сайта: публичные ссылки на файлы не заменяют веб-сервер с корректной раздачей HTML, JS, CSS и MIME types. Для сайта используй Object Storage + CDN или обычный хостинг.
