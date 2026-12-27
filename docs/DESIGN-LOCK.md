# DESIGN LOCK — СПК «ХОРОШОВО-1»

Статус: обязательный визуальный контракт для всех последующих UI-изменений.

## Палитра — только эти базовые токены

В `apps/web/src/styles.css` в `:root` зафиксированы:

| Token | Value | Назначение |
|---|---|---|
| `--ink` | `#0A3D42` | основной контрастный текст |
| `--ink-muted` | `#3D5C62` | вторичный текст |
| `--link` | `#1A7A82` | все текстовые ссылки |
| `--link-hover` | `#2A9AA3` | hover ссылок |
| `--primary` | `#3DB8C0` | бирюзовый primary |
| `--cta` | `#D4A03C` | охристый CTA |
| `--cta-deep` | `#B8832A` | граница/hover CTA |
| `--page` | `#F3FBFC` | основной фон страницы |
| `--page-warm` | `#F7F4EF` | тёплый фон секций |
| `--surface` | `#FFFFFF` | карточки и поверхности |
| `--border` | `#C5E4E7` | границы |
| `--header-bg` | `rgba(255,255,255,0.92)` | светлый glass header |
| `--grad-page` | dual radial + page-to-warm | фон страницы |
| `--grad-hero` | white → turquoise → warm | hero |
| `--grad-cta` | gold/ochre vertical gradient | основная CTA-кнопка |

Не вводить синий как брендовый цвет и не переопределять базовые токены в компонентных стилях.
Ant Design ConfigProvider читает те же CSS-переменные из `:root`: `colorPrimary` = `--primary`, ссылки = `--link`/`--link-hover`, а CTA = `--cta`. Не дублировать отдельную палитру в TypeScript. Ссылки никогда не окрашивать в охру.

## Защищённые элементы

Без отдельного согласования запрещено менять:
- значения девяти базовых CSS-переменных выше;
- классы `.spk-brand-name`, `.spk-hero-secondary`, `.spk-card`, `.spk-primary-btn`, `.spk-gold-cta`;
- официальный логотип, производные favicon/PWA icons и social preview `og-cover.svg`;
- заголовок страницы `СПК «ХОРОШОВО-1» — официальный портал кооператива`;
- Ant Design primary token и правила контраста.

## Чеклист любого UI-PR

- [ ] Нет запрещённых синих hex-кодов: `#1890ff`, `#1677ff`, `#007bff`, `#2f54eb`, `#096dd9`.
- [ ] Нет возврата старой голубой палитры (#0286CC, #0074B8, #005F96 и аналогов).
- [ ] Золото используется только для главного CTA/точечного акцента; обычные ссылки — бирюзовые.
- [ ] Кабинеты, бухгалтерия и админка используют общие переменные, белые карточки и светлые поверхности.
- [ ] Проверены ширины 360, 390, 430 px и desktop; нет горизонтального переполнения.
- [ ] Проверен режим «Крупно и контрастно», фокус клавиатуры и контраст текста.
- [ ] Название СПК не ломается на дефисе или внутри кавычек.
- [ ] Логотип не растянут; изображения сохраняют `object-fit:contain`.
- [ ] Не появились персональные телефоны, адреса, частные данные или неопубликованные финансовые значения.

## Логотип и favicon

Единственный источник — `apps/web/public/images/logo-khoroshovo-1.png`.
Генератор `apps/web/scripts/generate-brand-icons.sh` создаёт:
`logo.png`, `favicon.png`, `favicon.ico` (16/32/48), `favicon-16x16.png`,
`favicon-32x32.png`, `favicon-48x48.png`, `apple-touch-icon.png` (180),
`android-chrome-192x192.png`, `android-chrome-512x512.png` и SVG-обёртку.
Пути в HTML используют `%BASE_URL%`, чтобы работать на VPS `/` и Pages `/spk-khoroshovo-1/`.

## Эталонный скриншот

Эталонный desktop/mobile screenshot добавляется сюда после визуального утверждения главной страницы. До утверждения снимок не считается эталоном и не должен использоваться как автоматическая визуальная baseline.

## CI

`apps/web/scripts/verify-design-lock.mjs` проверяет запрещённые цвета в исходниках web,
точные значения токенов, обязательные классы, SEO title и наличие favicon/PWA assets
в `public` и собранном `dist`. Скрипт запускается отдельным шагом CI и в Pages workflow.


## Дополнительные золотые рамки и фоновые акценты

Добавляемые классы — `.spk-section-gold`, `.spk-section-title`, `.spk-text-gold`, `.spk-bg-teal`, `.spk-bg-ochre`, `.spk-stars`, `.spk-glow-gold`. Они не переопределяют существующие защищённые бренд-классы и базовые девять токенов; используются только как дополнительные UI-обёртки и поверхности. Бирюзовые и охристые поверхности остаются светлыми: `.spk-bg-teal` — мягкая бирюза, `.spk-bg-ochre` — светлая тёплая поверхность. Тёмные заливки карточек и header запрещены; документы, Устав, собрания и контакты получают золотые рамки. Заголовки карточек кабинетов получают общую золотую пилюлю.

## Запрет на изменение динамических контрактов

UI-PR, использующий эти стили, не должен менять поведение и контракты:
- `apps/api/src/index.ts`, `public-routes.ts`, `middleware/session.ts`, `session-errors.ts`, публичный method-aware allowlist, все API пути/методы, схемы, коды ответов и preHandler;
- auth/register/login/CAPTCHA/ESIA, JWT-cookie, сессии, `/api/me`, `/api/health`, `/api/ready`, `/api/weather`, public landing, announcements, meetings, infrastructure, access-points, messengers, forum, guest-chat, documents, cameras, admin, ballots, results и audit;
- Prisma schema, migrations, seeds, PostgreSQL roles, audit triggers;
- `dataAdapter.ts`, `publicWeather.ts`, static/API mapping, IndexedDB/localStorage overlays, weather validation and refresh lifecycle;
- `apps/web/public/data/*.json`, утверждённые финансы, Устав и реестр участков;
- регистрация, согласие ПДн, вход, кабинет, выход, роли/permissions, документы upload/download/SHA-256/лимиты, чат/форум, собрания/голосования;
- MAX/VK/Telegram/WhatsApp, 1С, Контур, LiveKit, MediaMTX, Ollama, Caddy, Docker Compose и deploy configuration.

Разрешены исправления состояния загрузки/ошибки публичной главной, API-маппинга публичных данных без изменения серверного контракта, CSS, декоративные классы, иконки и обёртки вокруг существующих компонентов. Пустые API-массивы не заменять статическими публикациями. Не менять noindex/nofollow и публичные POST `/api/public/ai/assistant`, `/api/public/calls/guest-access` без отдельного согласования. Не запускать production deployment или миграции БД в рамках визуального PR.
