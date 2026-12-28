# DESIGN LOCK — СПК «ХОРОШОВО-1»

Обязательный контракт для публичной витрины, входа и всех кабинетов. Менять токены, ConfigProvider или theme stylesheet можно только в PR с маркером `[design-lock]` и явным ревью владельца проекта.

## Каноническая палитра

Единственный источник — один блок `:root` в `apps/web/src/styles.css`. Компоненты используют CSS variables, а не локальные брендовые hex.

| Токен | Значение | Применение |
|---|---|---|
| `--ink` | `#0A3D42` | основной текст |
| `--ink-muted` | `#3D5C62` | вторичный текст |
| `--teal-700` | `#0F6F76` | глубокая бирюза |
| `--teal-600` | `#1A7A82` | ссылки |
| `--teal-500` | `#2A9AA3` | hover ссылок |
| `--teal-400` | `#3DB8C0` | focus и мягкий акцент |
| `--teal-50` | `#E6F7F8` | светлые поверхности |
| `--gold-500` | `#C9A227` | золотые рамки |
| `--gold-400` | `#D4B44A` | отблески |
| `--ochre-500` | `#D4A03C` | CTA |
| `--ochre-600` | `#B8832A` | hover CTA |
| `--page` | `#F3FBFC` | фон |
| `--page-warm` | `#F7F4EF` | тёплые поверхности |
| `--surface` | `#FFFFFF` | карточки |
| `--border-teal` | `#C5E4E7` | границы |

Служебные aliases `--link`, `--primary`, `--cta`, `--border` ссылаются на базовые токены. Ant Design ConfigProvider читает CSS variables. Обычная primary-кнопка — бирюзовая заливка; gold CTA — только явно отмеченное главное действие; secondary — контрастный outline teal. Ссылки — teal. Запрещены синие/индиго primary, Ant default blue, тёмный forest page/header и горчичные ссылки.

## Журнальный стиль

- Фон: двойной radial teal/gold + переход page → page-warm.
- Hero/карточки: светлый градиент white → teal-50 → warm.
- Каждая публичная секция главной страницы и ключевые карточки кабинетов получают `.spk-section-gold` — золотую обёртку и мягкую тень.
- Заголовок бренда использует teal/gold shimmer; `prefers-reduced-motion` выключает анимацию.
- Sticky header — light glass; таблицы — ink на white, teal-50 header, мягкий teal hover.
- Кабинеты используют ту же тему, sidebar soft teal и gold/ochre active marker.
- Один stylesheet: `apps/web/src/styles.css`; не подключать параллельные premium/industrial CSS layers.

## Контент и режимы

API 200 означает рендер нормализованного API payload независимо от `published:false`. Пустые секции показывают empty-state; skeleton разрешён только пока запрос pending. При API down/5xx/timeout витрина показывает static JSON fallback и индикатор «Офлайн-копия». Static JSON и изображения остаются в production build.

Пустые API-массивы не заменять старыми bundled публикациями, если в БД сохранено явное пустое значение. Неопубликованные сметы не раскрывают суммы; `spentRub:null` не равно нулю.

## Защищённые функции и безопасность

Не удалять public landing routes, static fallback, кабинеты, редактор публикаций, реестр, финансы, документы, обращения, собрания/голосования, оплату, чат, AI, realtime, звонки, камеры и интеграции. Серверные permissions — источник истины. Технический ADMIN не равен председателю, бухгалтеру или ревизору. AI/SSE/WS не обходят authZ. Публичный API не раскрывает ПДн, частные участки, долги и внутренние камеры. SQL audit-триггеры и `packages/permissions` не ослаблять.

## Правила PR

1. Токены, ConfigProvider, theme stylesheet и брендовые классы меняются только с маркером `[design-lock]` и явным ревью.
2. Feature PR использует только CSS variables и семантические классы; локальные брендовые hex запрещены.
3. Нельзя удалять static fallback, public landing contract, seed действующего Устава или публичные документы.
4. Не добавлять новые theme layers. Индексация по умолчанию выключена; включение допускается только явными build-параметрами `VITE_ALLOW_INDEX=true` и `PUBLIC_ORIGIN=https://...`. Временные хосты `*.sslip.io` принудительно остаются `noindex,nofollow`. Фрагменты `/#section` являются якорями одной страницы и не должны дублироваться как отдельные URL в sitemap. Включение индексации нового домена требует отдельного подтверждения владельца.
5. Не помещать секреты в git или `VITE_*`; не менять production env/БД и не запускать миграции в UI PR.

## Обязательный smoke checklist

- [ ] Home desktop/mobile (360/390/430 px), API 200 и offline fallback.
- [ ] Login и сессия после refresh.
- [ ] Cabinet shell, sidebar, роли, keyboard focus.
- [ ] Таблица, форма, модалка, empty-state.
- [ ] Нет синего primary/link/focus; primary teal fill, gold CTA только для главных действий, secondary teal outline.
- [ ] Золотые рамки, светлый фон/header, contrast и reduced motion.
- [ ] `node apps/web/scripts/verify-design-lock.mjs` includes `verify-images.mjs` and checks public/dist image paths.
- [ ] SEO title/description/canonical/OG/JSON-LD; sslip остаётся noindex.
- [ ] Static JSON, images, PNG/WebP fallback и Устав доступны.
- [ ] Нет утечки ПДн/чужих начислений; роли проверяются сервером.

## Publish flow

Редактор кабинета вызывает `PATCH /api/admin/landing/:section` через `dataAdapter.saveLandingSection`. API проверяет роль через `canEditLandingSection`, валидирует payload, сохраняет секцию и audit row в одной транзакции. Публичная витрина читает её через `GET /api/public/landing`. Документы становятся публичными только с `isPublic=true` и серверной проверкой файла/SHA-256. Права на объявления, документы, собрания и сметы задаются серверной матрицей; UI только отображает доступные действия.


## SEO и публикация

`PUBLIC_ORIGIN` задаёт canonical/OG/Twitter URL для web build (для обратной совместимости также читается `PUBLIC_SITE_URL`). `VITE_ALLOW_INDEX` — явный opt-in для статической SEO-сборки: значение по умолчанию `false`; домены `*.sslip.io`, localhost и loopback остаются noindex даже при ошибочно включённом флаге. Sitemap строится только из реальных публичных страниц и опубликованных публичных документов snapshot; приватные и черновые документы исключаются. Фрагменты `/#section` не являются отдельными sitemap URL.

## Оплата взносов

Кабинет использует `GET /api/payments/capabilities`: QR доступен только при корректных server-side банковских реквизитах, эквайринг — только при валидно настроенном провайдере. Фаза 1 — QR/платёжные реквизиты и сверка выписки РСХБ. Платёж создаётся через `POST /api/payments/receipts` с idempotency key и сверкой точной суммы с непогашенным начислением. Статус `SUCCEEDED` выставляется только после проверенного webhook либо ручной сверки с фискальным подтверждением; интерфейс браузера не может подтвердить оплату. При отсутствии конфигурации методы отключаются с сообщением «Сервис оплаты настраивается».


## Mobile shell lock

At widths below 768px, public and cabinet headers must remain compact single-row controls (target 56px; never a 2–3 row sticky navigation block). Public sections remain reachable from the hamburger drawer; the public header exposes only brand, menu and cabinet CTA. Cabinet navigation uses the existing drawer and bottom navigation. The public bottom bar contains no more than five actions (home, announcements, meetings, cabinet, more); other destinations stay in the drawer. Fixed bottom navigation must include safe-area padding, and page content must reserve matching bottom space. Anchor targets use scroll margins so headings are not hidden by sticky headers. Do not add a second mobile theme or duplicate the desktop link catalogue in a sticky row.

Responsive acceptance widths: 375, 390, 768, 1024 and 1440 CSS pixels. Verify the page can scroll naturally at 375px and that no fixed/sticky element overlaps content, forms or payment controls. Tables may scroll only inside their own wrapper.


## Mobile cabinets and payment flow

At widths below 768px, the member cabinet replaces its long row of section buttons with one full-width, accessible section selector. The active role selector and logout/home actions remain visible without creating a multi-row sticky header. Accounting data (budget lines, attachments, annual reconciliation and document registry) and administrative user/registration lists use compact, readable cards on mobile; desktop tables remain available at tablet and desktop widths. Any remaining wide tables may scroll only inside their own table wrapper.

The payment screen is a touch-first sequence: choose a plot, select an outstanding charge, choose an available server-configured method, then create a payment. Charge cards show the outstanding amount and selected state. QR content scales to the viewport and payment actions stack vertically on narrow screens. Mobile presentation must not alter charge amounts, idempotency keys, payment creation, provider capability checks, webhook verification, reconciliation or payment status. A browser-side action must never mark a payment as successful.

Acceptance widths: 375, 390, 768, 1024 and 1440 CSS pixels. Verify navigation, forms, uploads, payment selection, QR rendering and status checks at 375/390px; no page-level horizontal overflow is allowed.


## Service-worker and cache invalidation

- The production web bundle registers `/sw.js` (or the configured Vite base path) only in production.
- The worker calls `skipWaiting()` during install and `clients.claim()` during activation; activation removes legacy Cache Storage entries so already-open clients move to the new worker without requiring private browsing.
- HTML navigations and `/index.html` are network-only with `cache: no-store`. API GET/HEAD requests are network-only; all API responses carry `Cache-Control: no-store` at the reverse proxy.
- Nginx serves `/index.html`, SPA navigation responses and `/sw.js` with no-store/revalidation headers. Fingerprinted assets may retain immutable caching.
- Never cache authentication, payment, personal-data or API responses in the service worker.
