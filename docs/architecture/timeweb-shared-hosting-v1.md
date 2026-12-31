# Архитектура переноса СПК «Хорошово-1» на обычный shared hosting Timeweb

**Статус:** проектный документ, не инструкция для production  
**Исходная ветка:** `main`  
**Срез исходного кода:** `main` на 31.12.2026, HEAD `80f5d502a121a00f099a8af97adcdd84c98f0993b8cbbf66b01f02b31ff891d8`  
**Целевая площадка:** обычный виртуальный хостинг Timeweb `vh434.timeweb.ru`, на данный момент подтверждён только FTP; SSH не подтверждён.

## 1. Цель и ограничения

Цель — сохранить пользовательские функции сайта и данные СПК при переносе на обычный виртуальный хостинг, не затрагивая действующую площадку до отдельной приёмки новой.

Это не перенос Docker Compose на VPS. Документы `deploy/TIMEWEB-MIGRATION.md`, `deploy/MIGRATE_TIMEWEB.md` и `deploy/MIGRATION-TIMEWEB.md` описывают VPS/Docker-сценарий. Их команды нельзя напрямую выполнять на shared hosting.

По исходному коду подтверждены:
- web: React 18 + Vite 6 + TypeScript + Ant Design;
- API: Node.js + Fastify 5 + TypeScript;
- БД: PostgreSQL + Prisma;
- realtime: WebSocket и PostgreSQL notifications;
- звонки: LiveKit;
- видеопотоки: MediaMTX;
- хранилище документов: файловое и S3-compatible варианты;
- монорепозиторий: pnpm/Turbo и workspace packages.

В репозитории не найден PHP backend entrypoint в проверенных корневых путях. Поэтому нельзя считать, что приложение уже запускается на PHP-хостинге.

## 2. Техническое решение пока не выбрано

До получения характеристик тарифа нельзя окончательно выбрать backend и СУБД.

| Вариант | Что сохраняется | Что потребуется | Оценка |
|---|---|---|---|
| A. Статика + PHP API + MySQL/Percona | React UI после статической сборки; пользовательские сценарии после переноса backend | Реализовать PHP API, перенести Prisma/PostgreSQL-модель и SQL-логику на MySQL, переписать миграции/транзакции/аудит/Realtime; адаптировать файлы и фоновые задачи | Большая отдельная разработка и глубокая проверка целостности данных |
| B. Статический frontend на Timeweb + внешний API/PostgreSQL | Большая часть существующего Node/Fastify backend | Найти и оплатить/настроить внешнюю среду для API, PostgreSQL, файлов и realtime; CORS, TLS, секреты, мониторинг | Меньше переписывания, но backend не размещается полностью на shared hosting |
| C. Полностью внешний backend и БД, Timeweb только как домен/статика | Почти вся текущая серверная архитектура | Внешняя инфраструктура всё равно нужна; не решает задачу полного отказа от VPS | Резервный вариант, если shared hosting не подходит |

**Уточнение после проверки официальной документации Timeweb:** вариант B в смысле «запустить текущий Node/Fastify API на этом виртуальном хостинге» исключён: Timeweb прямо указывает, что Node.js на виртуальном хостинге не поддерживается. Вариант B возможен только с API/PostgreSQL на отдельной внешней среде, а Timeweb использовать для frontend. Если принципиально нужен backend на выбранном shared hosting, остаётся вариант A — перенос backend на PHP и MySQL, но это фактически переписывание серверной части и адаптация схемы данных. До оценки такого объёма не начинать реализацию.

## 3. Что запросить/проверить у Timeweb

Нужны фактические значения из панели тарифа или письменный ответ поддержки:

1. Версии PHP, в том числе PHP 8.2+ и возможность выбрать версию отдельно для домена.
2. Доступные PHP extensions: pdo_mysql, mbstring, intl, openssl, curl, fileinfo, gd/imagick, zip, sodium; наличие Composer и CLI PHP.
3. MySQL/Percona: версия, лимит БД и диска, максимальные соединения, размер импорта, доступ к внешним соединениям и транзакциям InnoDB.
4. SSH/SFTP: включён ли SSH shell; если нет — только FTP или доступен SFTP.
5. Cron: минимальный интервал, лимит времени выполнения, параллельность и доступ к CLI.
6. PHP runtime: memory_limit, max_execution_time, upload_max_filesize, post_max_size, ограничения на длительные запросы.
7. Внешние HTTPS-соединения, DNS, TLS, SMTP и ограничения исходящего трафика.
8. Поддерживаются ли Node.js приложения с постоянно работающим процессом, WebSocket и долгие соединения на этом конкретном тарифе. Не считать поддержку доступной, пока провайдер её не подтвердит.
9. Есть ли приватное хранилище файлов вне webroot, резервное копирование, восстановление и retention.
10. Можно ли подключить отдельную БД/сервер по защищённому соединению, если БД не локальная.

### Подтверждено публичной документацией Timeweb

Проверено по официальной справке Timeweb (дата проверки: 31.12.2026):
- Node.js-проекты на виртуальном хостинге не поддерживаются; провайдер рекомендует VDS/VPS или выделенный сервер: [ограничения и поддерживаемые технологии](https://timeweb.com/ru/docs/virtualnyj-hosting/obshchaya-informaciya-o-hostinge/pravila-i-ogranicheniya-na-hostinge/).
- Постоянные пользовательские службы и долговременные процессы отключены; для них Timeweb рекомендует VDS. Входящий UDP недоступен; нестандартные входящие порты для собственных процессов открыть нельзя. На аккаунт действует лимит до 40 одновременных процессов.
- Для MySQL указаны максимум 100 одновременных соединений и max_allowed_packet 20 МБ.
- Для классического хостинга справка указывает PHP memory_limit до 1024 МБ и max_execution_time до 800 секунд; это верхние ограничения услуги, а не гарантия выделения такого ресурса конкретному сайту.
- PHP 8.2+ доступен на части серверов; фактический список зависит от ОС/сервера. Если нужной версии нет, провайдер предлагает перенос аккаунта на сервер с нужной версией: [технические параметры](https://timeweb.com/ru/docs/virtualnyj-hosting/obshchaya-informaciya-o-hostinge/osobennosti-tekhnicheskogo-resheniya/) и [смена PHP](https://timeweb.com/ru/docs/virtualnyj-hosting/php/izmenenie-versii-php/).
- Cron настраивается через панель управления, а не через системный crontab: [инструкция Cron](https://timeweb.com/ru/docs/virtualnyj-hosting/planirovshchik-zadanij-cron/).

Эти общие сведения не заменяют проверку конкретного аккаунта vh434 и его тарифа.

Версия PHP, показанная в phpMyAdmin, не считается доказательством версии PHP, назначенной домену.

## 4. Инвентаризация 13 функциональных разделов

Статус «найдено» означает наличие кода/модели/маршрута. Это не подтверждение production-сценария.

### 1. Публичная часть и редактор

**Frontend:** `apps/web/src/components/PublicLanding.tsx`, `PublicSeo.tsx`, `PublicCalendarRadio.tsx`, `SiteContacts.tsx`, `LandingEditor.tsx`, `PublicCommunity.tsx`, `PublicAssistantWidget.tsx`; `apps/web/src/data/siteContent.ts`.

**API:** `GET /api/public/landing`, `GET /api/public/seo`, `GET /api/public/privacy/operator`, `PATCH /api/admin/landing/:section`; публичная карта и summary — `GET /api/portal/summary`.

**БД:** `PublicLandingSection`, `Document`, `DocumentVersion`, `CalendarEvent`.

**Проверки:** сохранение каждого блока, публикация, история, права редактора, пустые данные, SEO/noindex, доступность изображений и статический fallback. Проверить, что частные сведения и live-видео ворот не попадают в публичную выдачу.

### 2. Регистрация, вход и профиль

**Frontend:** `RegistrationPanel.tsx`, `MfaSettingsPanel.tsx`, `VerificationDocumentsPanel.tsx`, часть `App.tsx).

**API:** `/api/auth/captcha`, `/api/auth/register`, `/api/auth/verify-contact`, `/api/auth/login`, `/api/auth/mfa/*`, `/api/auth/logout`, `/api/auth/session`, `/api/auth/me`, `/api/auth/esia/*`, `/api/admin/registration-requests/*`.

**БД:** `RegistrationRequest`, `VerificationCode`, `User`, `RevokedSession`, `MfaRecoveryCode`, `MfaLoginChallenge`, `OfficialPersonalDataConsent`.

**Проверки:** подтверждение контакта, повторные запросы, rate limit/CAPTCHA, восстановление доступа, MFA, отзыв сессий, cookies/CSRF и SMTP. Регистрация не должна автоматически выдавать членство или выборные полномочия.

### 3. Роли, назначения полномочий и кабинеты

**Frontend:** `LocalCabinet.tsx`, `AccountingCabinet.tsx`, `AdminConsole.tsx`, `RoleAppointmentsPanel.tsx`, `ConsentCollectionPanel.tsx`.

**API:** `/api/role-appointments/*`, `/api/admin/role-appointments/*`, `/api/admin/users/*`, `/api/admin/memberships/*`, `/api/cabinets/member`, `/api/cabinets/non-member`, `/api/cabinets/management/:cabinet`, `/api/authorization/me`.

**БД:** `User`, `UserRole`, `RoleAppointment`, `CooperativeMembership`, `BoardTerm`, `AuditCommissionTerm`, `StaffAcknowledgement`.

**Проверки:** матрица permission на каждом endpoint, доступ к данным только своего участка, документальные основания назначений, сроки полномочий и совместное действие нескольких ролей. Семь ролей: ADMIN, CHAIRMAN, BOARD, ACCOUNTANT, AUDITOR, GARDENER_MEMBER, USER_NON_MEMBER. Не объединять техническую и юридическую компетенцию.

### 4. Реестр участков

**Frontend:** раздел участков и импорт в `App.tsx`, `BulkImportPanel.tsx`, `LocalCabinet.tsx`.

**API:** `/api/plots`, `/api/plots/available`, `/api/plots/import/preview`, `/api/plots/import`, `/api/plots/generate-grid`, `/api/plots/:plotNumber/allocation-application`, `/api/plots/:plotNumber/transfer`, `/api/plots/:plotNumber`.

**Сервисы:** `apps/api/src/services/plots.ts`, `plot-allocation.ts`.

**БД:** `Plot`, `PlotStatusHistory`, `PlotTenure`, `Meter`, `MeterReading`.

**Проверки:** сверить фактические записи с документами и официальным снимком реестра. Обязательная контрольная цифра проекта — 283 = 267 с правообладателями + 16 UNASSIGNED/no confirmed rightsholder. Не создавать владельцев или кадастровые номера автоматически.

### 5. Начисления, платежи и бухгалтерия

**Frontend:** `PaymentsPage.tsx`, `AccountingCabinet.tsx`, `RecordTools.tsx`, `BulkImportPanel.tsx`.

**API:** `/api/billing/charges`, `/api/billing/charges/generate`, `/api/billing/electricity/accrue`, `/api/billing/charges/:chargeId/penalty`, `/api/payments/capabilities`, `/api/payments/:paymentId/status`, `/api/payments/receipts`, `/api/payments/bank-statement/rshb/import`, `/api/payments/provider/webhook`, `/api/payments/:paymentId/confirm-manual`.

**Сервисы:** `billing.ts`, `receipts.ts`, `acquiring/index.ts`, `idempotency.ts`.

**БД:** `TariffVersion`, `Charge`, `PenaltyCalculationLog`, `Payment`, `PaymentAllocation`, `LedgerEntry`, `LedgerLine`, `IntegrationBatch`, `IdempotencyRecord`.

**Проверки:** банковский QR по реквизитам отдельно от эквайринга; реальная конфигурация провайдера, подпись webhook, повторная доставка, возвраты, идемпотентность, сверка выписки и начислений. Импорт РСХБ проверять на копии данных; утверждённые сметы не заменять неподтверждёнными цифрами.

### 6. Собрания, повестки и голосования

**Frontend:** собрания/голосование в `App.tsx`, календарь и документы; `RecordTools.tsx`.

**API:** `/api/meetings`, `/api/meetings/:meetingId`, `/api/meetings/:meetingId/protocol-draft`, `/api/meetings/:meetingId/agenda-notices/queue`, `/api/meetings/:meetingId/agenda/:agendaItemId/results`, `/api/meetings/:meetingId/agenda/:agendaItemId/ballots`.

**Сервисы:** `voting.ts`, `voting-receipts.ts`, `meeting-docs.ts`.

**БД:** `Meeting`, `MeetingEligibilitySnapshot`, `AgendaItem`, `Ballot`.

**Проверки:** неизменность снимка голосующих, повторное голосование, кворум, протокол и правовая допустимость конкретной процедуры по Уставу и закону. Не объявлять электронное голосование юридически действительным только по наличию функции.

### 7. Документы и файловое хранилище

**Frontend:** `DocumentCenter.tsx`, `DocumentMediaPlayer.tsx`, `VerificationDocumentsPanel.tsx`.

**API:** `/api/documents`, `/api/documents/ocr`, `/api/documents/upload`, `/api/documents/:documentId`, `/api/documents/:documentId/restore`, `/api/documents/:documentId/presigned-download`, `/api/documents/:documentId/download`, `/api/integrations/documents/import`.

**Сервисы:** `document-access.ts`, `document-storage.ts`, `document-media.ts`, `document-import.ts`, `ocr.ts`.

**БД:** `Document`, `DocumentVersion`.

**Проверки:** переносить метаданные и бинарные файлы; проверить SHA-256, приватные ссылки, MIME/размер, версии, архив, права, backup/restore. На shared hosting нужен private storage вне публичного webroot; если это недоступно, выбрать внешнее хранилище.

### 8. Обращения и претензии

**Frontend:** `ClaimsPanel.tsx`, соответствующие панели в `App.tsx`.

**API:** `/api/appeals`, `/api/appeals/mine`, `/api/appeals/inbox`, `/api/appeals/:ticketId`, `/api/appeals/:ticketId/replies`, `/api/appeals/:ticketId/status`, `/api/claims/preview`, `/api/claims/send`, `/api/claims/history`, `/api/claims/recipients`.

**Сервисы/БД:** `appeals.ts`, `claims.ts`, `Ticket`.

**Проверки:** доступ заявителя и уполномоченных лиц, согласие ПДн, вложения, уведомления, история, сроки и статусы.

### 9. Чаты, форум и realtime

**Frontend:** `PrivateChatsPanel.tsx`, `PublicCommunity.tsx`, общий чат/форум в `App.tsx`.

**API:** `/api/chat/:channel/messages`, `/api/private-chats/*`, `/api/forum/*`, `/api/public/guest-chat/messages`, `/api/admin/guest-chat/messages/*`; WebSocket gateway создаётся в `realtime-websocket.ts`.

**Сервисы/БД:** `chat.ts`, `private-chat.ts`, `forum.ts`, `realtime-postgres-bus.ts`; `ChatChannel`, `ChatMessage`, `ForumReply`, `ForumTopicLike`, `PrivateConversation`, `PrivateConversationMember`, `PrivateMessage`, `PrivateMessageAttachment`, `PrivateMessageReaction`, `PublicGuestMessage`.

**Проверки:** авторизация каждого соединения, повторная проверка прав, переподключение, вложения, rate limit, модерация, уведомления. Если shared hosting не поддерживает WebSocket и постоянные процессы — нужен внешний realtime или адаптация на polling с ограничениями.

### 10. Звонки и камеры

**Frontend:** `LiveKitCallPanel.tsx`, `GateCameras.tsx`, `DocumentMediaPlayer.tsx`.

**API:** `/api/calls/access`, `/api/public/calls/guest-access`, `/api/calls/recordings/start`, `/api/calls/recordings/stop`, `/api/portal/gate-cameras`.

**Сервисы/инфраструктура:** `calls.ts`, `livekit-server-sdk`, `deploy/livekit.yaml`, `deploy/mediamtx.yml`, Caddy routes.

**БД:** `Meeting`, `Document` и связанные записи; проверить фактическую модель хранения записей и метаданных.

**Проверки:** LiveKit и MediaMTX не считать сервисами shared hosting. Требуются отдельные медиасерверы/внешняя инфраструктура, тест двух устройств из разных сетей, ICE/TURN, приватный просмотр камер, запрет публичного live-feed. Запись — только с правами и согласием.

### 11. ИИ-помощник

**Frontend:** `AssistantPanel.tsx`, `PublicAssistantWidget.tsx`.

**API:** `/api/public/ai/assistant`, `/api/assistant/status`, `/api/assistant/chat`, MCP endpoint через `registerMcpRoute`.

**Сервис:** `assistant.ts`, `mcp.ts`.

**БД:** проверять историю и связи с документами/пользователем; не считать наличие провайдеров доказательством индекса знаний.

**Проверки:** выбранный внешний provider, секреты только на сервере, роли и изоляция закрытых документов, prompt injection, цитаты с версией/пунктом, fallback и лимиты. Ollama на shared hosting не планировать без подтверждения длительного процесса и RAM.

### 12. Мессенджеры и деловые интеграции

**Frontend:** `MessengerAccountPanel.tsx`, `IntegrationsPanel.tsx`, `BulkImportPanel.tsx`.

**API:** `/api/integrations/status`, `/api/integrations/1c/import`, `/api/integrations/1c/sync`, `/api/integrations/kontur/reports`, `/api/integrations/kontur/sync`, `/api/integrations/kontur/receipts`, `/api/integrations/max/webhook`, `/api/webhooks/max`, `/api/webhooks/whatsapp`, `/api/max/*`, `/api/messengers/whatsapp/*`.

**Сервисы/БД:** `oneC.ts`, `kontur.ts`, `messengers.ts`, `messenger-webhooks.ts`, `messenger-binding-store.ts`, `MaxBindingChallenge`, `MaxConversationLink`, `MessengerBindingChallenge`, `MessengerConversationLink`.

**Проверки:** каждый provider отдельно: credentials, webhook signature, mapping, delivery, retries, privacy. В коде `syncOneC()` на текущем срезе описан как проверка соединения с `imported: 0`; не маркировать полноценную синхронизацию. Контур также требует сквозной проверки.

### 13. Безопасность, ПДн, аудит, offline и эксплуатация

**Frontend:** `dataAdapter.ts`, `offlineStorage.ts`, `gardenCalendarSync.ts`, тесты offline/outbox; consent/MFA panels.

**API:** middleware session/rate-limit/public routes; `/api/privacy/*`, `/api/admin/privacy/*`, `/api/audit`, health/ready endpoints.

**Сервисы/пакеты:** `packages/permissions`, `packages/audit`, `authorization.ts`, `idempotency.ts`, `notifications.ts`, `session-revocation.test.ts`.

**БД:** `AuditLog`, `ConsentOperatorProfile`, `ConsentPurpose`, `ConsentRecord`, `ConsentWithdrawal`, `OfficialPersonalDataConsent`, `StaffAcknowledgement`, `IdempotencyRecord`, `RevokedSession`.

**Проверки:** полный перечень audit events, защита от изменения/удаления, retention, резервное копирование и восстановление, 152-ФЗ процессы и договоры, offline queue/conflict handling, CSRF/CORS, secrets. Документы по ПДн не являются сами по себе юридическим подтверждением соответствия.

## 5. Состояние тестов и CI

В репозитории есть:
- сервисные тесты в `apps/api/src/services/*.test.ts`;
- middleware тесты;
- интеграционные HTTP/realtime тесты в `apps/api/src/integration`;
- frontend unit tests в `apps/web/src/utils` и `apps/web/src/lib`;
- workflows: `ci-build-check.yml`, `ci-db-check.yml`, `codeql.yml`, `design-lock-check.yml`, deploy workflows и read-only audit.

Проверки тестов существуют для многих сервисов, но их наличие не доказывает полное покрытие всех экранов и end-to-end сценариев. Перед приёмкой shared-hosting нужен отдельный набор acceptance tests и staging среда.

## 6. Критические архитектурные разрывы при варианте PHP + MySQL

1. Prisma schema и миграции ориентированы на PostgreSQL; требуется проверить несовместимые типы, JSON, enum, индексы, транзакции, SQL triggers, partial indexes и функции.
2. PostgreSQL audit immutability нельзя механически перенести. Нужно заново спроектировать MySQL triggers/privileges и тестировать обходные пути.
3. WebSocket + PostgreSQL notifications не переносятся напрямую; нужен внешний realtime либо polling.
4. LiveKit и MediaMTX — отдельные сервисы, не PHP-модули.
5. Фоновые задачи, email/webhooks, AI и синхронизация требуют cron/worker и устойчивых outbound HTTPS запросов.
6. Файловое хранилище должно быть приватным, резервируемым и доступным после обновления сайта.
7. Перенос данных должен учитывать связи, последовательности/ID, уникальные ограничения, временные зоны, денежную точность, binary files и checksum.
8. Необходимо переписать серверную авторизацию и проверку ролей, а не переносить только frontend.
9. Не переносить localStorage/IndexedDB как источник истины для финансовых, юридических или членских данных.
10. Не включать production cutover, DNS или изменение рабочей БД в рамках разработки.

## 7. План работ

### Этап 0 — получить характеристики тарифа
Закрыть вопросы из раздела 3 и сохранить подтверждение от Timeweb.

### Этап 1 — точная техническая карта
Для каждого frontend action составить endpoint, schema, service, Prisma model, permission, audit event и test mapping. Найти несвязанные кнопки и запросы. Проверить тесты и workflows.

### Этап 2 — архитектурное решение
Сравнить PHP/MySQL rewrite и статический frontend + внешний API/PostgreSQL по срокам, стоимости, рискам данных и поддержке realtime. Не принимать решение по одному только факту доступности FTP.

### Этап 3 — прототип без production данных
Собрать минимальный staging: статический frontend, авторизация тестового пользователя, одна read-only публичная API операция и один кабинетный запрос. Только синтетические тестовые данные.

### Этап 4 — миграция данных
Разработать экспорт/импорт с dry-run, mapping, counts, checksums, referential-integrity checks, report of rejected rows и повторяемостью. Сначала тестовая копия. Источник не изменять.

### Этап 5 — функциональная приёмка
Проверить все 13 разделов на desktop/mobile, с ролями, ошибками API, недоступностью внешних сервисов, backup/restore и privacy boundaries.

### Этап 6 — отдельное решение о cutover
Только после успешной приёмки и отдельного явного согласования: план окна переключения, финальная синхронизация, DNS, мониторинг и rollback. До этого старая площадка остаётся нетронутой.

## 8. Запреты и критерии «готово»

- Не использовать реальные персональные/финансовые данные на staging без отдельного защищённого плана и правового основания.
- Не выводить secrets, пароли, токены и приватные URL в issue/PR/логи.
- Не выполнять production migration, deploy, FTP upload, DNS change или изменение рабочей БД без отдельного разрешения.
- Не удалять исходную БД, файлы или старую площадку после переключения без подтверждённого периода хранения и теста восстановления.
- Функция считается принятой только при наличии: код; корректная конфигурация; CI; сквозной тест на staging; доказательство сохранения данных; проверка доступа; результат backup/restore.

**Ближайшая блокирующая задача:** подтвердить в панели конкретного аккаунта PHP 8.2+, MySQL, cron, SSH/SFTP и файловые лимиты; Node.js и постоянные процессы на обычном виртуальном хостинге уже исключены официальной документацией. После этого сравнить стоимость внешнего API/VPS с объёмом полного переписывания backend на PHP/MySQL.
