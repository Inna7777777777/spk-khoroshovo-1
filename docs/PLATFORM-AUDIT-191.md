# Аудит этапов A/B — единая цифровая платформа СПК «Хорошово-1» (#191)

**Срез исходников:** main, commit `13b62a3901e9d1ae6f94a157e28826e9496b0fd7fc225c89dabfc87e6b9e01c8` (27.12.2026).  
**Назначение:** инвентаризация навигации, Fastify API, Prisma, разрешений, правовых ограничений и фактических разрывов перед этапом C.  
**Граница достоверности:** наличие компонента/маршрута/модели подтверждает реализацию в исходниках, но не означает успешную работу в production. Для production-ready требуется сквозной тест с реальными настройками и данными.

## 1. Правовая и предметная модель

- Организационно-правовая форма — **садоводческий потребительский кооператив (СПК)**, ОГРН 1167746829579. Нельзя подменять его СНТ/ТСН.
- В репозитории находится PDF зарегистрированного Устава `docs/legal/ustav-spk-khoroshovo-1.pdf`; публичная краткая выжимка — `apps/web/public/data/charter-summary.json`. Устав утверждён учредительным собранием, протокол № 2016-1 от 29.08.2016. По материалам проекта новая редакция Устава СПК не принималась.
- В Library обнаружен отдельный файл «Устав новый Хорошово (08.2025)» — это проект новой редакции **СНТ**, а не зарегистрированный Устав СПК. Он не должен быть источником ролевых полномочий или автоматической смены организационно-правовой формы.
- Правообладатель участка и член кооператива — разные юридические статусы. Наличие участка само по себе не создаёт членство, членские права или право голоса.
- В выжимке зарегистрированного Устава указано: «один член — один голос» после полной уплаты паевого взноса; Общее собрание — высший орган; Правление и председатель — исполнительные органы; Ревизионная комиссия/ревизор — контрольный орган.
- Существенные ограничения, которые должны быть отражены в workflow и проверках: компетенция Общего собрания по приёму/исключению членов, утверждению сметы и годовой отчётности; Правление распоряжается средствами только в пределах утверждённой сметы; председатель имеет отдельный лимит первой подписи до 100 000 ₽; заседание Правления по п. 10.12 требует присутствия всех членов Правления (сверять с полным PDF перед формированием юридически значимого сценария). Годовая отчётность и смета подлежат предварительной проверке ревизионным органом.
- Проектная структура реестра неизменна: **283 участка = 267 с правообладателями + 16 без подтверждённого правообладателя**. Для последних использовать `UNASSIGNED`; не создавать фиктивных владельцев, кадастровых номеров и не переносить старые числа.

## 2. Инвентаризация навигации (26 разделов)

| Раздел UI | Текущий компонент/назначение | API / данные | Технические права |
|---|---|---|---|
| Администратор | `AdminConsole` | `/api/admin/users`, регистрации, роли, memberships | `cabinet:admin`, users/roles manage |
| Подтверждение полномочий | `RoleAppointmentsPanel` | `/api/role-appointments/mine`, `/api/admin/role-appointments` | ADMIN review; назначаемые роли подтверждаются документами/решениями |
| Согласия ПДн | `ConsentCollectionPanel` | `/api/privacy/consents`, `/api/admin/privacy/consents` | серверная фиксация согласия и отзыва |
| Обзор | `Overview` в App | `/api/public/landing`, summary, meetings | персональный экран, публичные сводные данные |
| Кабинет члена СПК | `PersonalCabinet` | `/api/cabinets/member` | `cabinet:member`, own plot/billing, голосование при наличии права |
| Кабинет правообладателя без членства | `PersonalCabinet` | `/api/cabinets/non-member` | `cabinet:non_member`, только собственные данные; без права голоса члена |
| Председатель | `ManagementCabinet` | `/api/cabinets/management/chairman` | `cabinet:chairman`, операционные полномочия в рамках Устава |
| Правление | `ManagementCabinet` | `/api/cabinets/management/board` | `cabinet:board`, коллегиальная компетенция; проверка состава/кворума |
| Бухгалтерия | `AccountingCabinet` | billing, payments, receipts, exports | `cabinet:accountant`, бухгалтерские операции |
| Уведомления и претензии | claims panel | `/api/claims/*` | `claims:manage` |
| Ревизионная комиссия и аудит | audit page | `/api/audit`, документы/источники ревизии | `audit:read`, `revision:read_sources`, `revision:upload_act` |
| Календарь | calendar page | `/api/calendar/events` | `calendar:read/write` |
| Контакты | ContactsPage / SiteContacts | messengers, appeals | публичные контакты и безопасные ссылки |
| MAX / WhatsApp | `MessengerAccountPanel` | binding challenges, webhooks, link status | собственная привязка; наличие webhook ≠ подключённый внешний аккаунт |
| Погода | WeatherWidget | `/api/weather` | внешний Open-Meteo; показывать источник/свежесть |
| Аудио-/видеозвонки | `CallsPanel`, `LiveKitCallPanel` | `/api/calls/access`, recording endpoints | `calls:join/host/record`; требуется реальный LiveKit |
| Форум | ForumPage | `/api/forum/topics`, replies, likes | `chat:use/write/moderate` |
| СПК-Ассистент | `AssistantPanel`, public widget | `/api/assistant/status`, `/api/assistant/chat` | ответы и инструменты должны соблюдать права вызывающего пользователя |
| Начисления и оплаты | `PaymentsPage` | `/api/billing/*`, `/api/payments/*` | `billing:read_own/all`, `payments:create_own` |
| Участки | plots page | `/api/plots/*` | own/all, write, verify legal status |
| Собрания и голосования | meetings page | `/api/meetings/*` | read/manage/vote; право голоса проверяется отдельно |
| Общий чат | chat page | `/api/chat/:channel/messages` | `chat:use/write/moderate` |
| Личные сообщения | `PrivateChatsPanel` | `/api/private-chats/*` | только участники соответствующего диалога |
| Обращения | appeals page | `/api/appeals/*` | create own / manage |
| Документы | `DocumentCenter` | `/api/documents/*` | `docs:read/write`, объектная видимость |
| Интеграции 1С/Контур | `IntegrationsPanel` | `/api/integrations/*` | `integrations:manage`, отдельная проверка внешних credentials |
| Публичная главная | `PublicLanding` + `LandingEditor` | `/api/public/landing`, `/api/admin/landing/:section` | редактирование только по section-specific permissions |

## 3. Ролевой контур (сопоставление с Уставом)

Разрешения в коде определены в `packages/permissions/src/index.ts`. Они аддитивны по всем назначенным ролям; `activeRole` — контекст интерфейса, а не граница безопасности. Поэтому сервер обязан проверять каждый permission и принадлежность объекта независимо от выбранной роли.

| Роль | Что разрешено в коде | Правовая граница / контроль |
|---|---|---|
| Правообладатель без членства (`USER_NON_MEMBER`) | чтение собственных участков/начислений/документов, подача показаний, собственная оплата, обращения, чат | не получает членское голосование и полномочия органа кооператива |
| Член СПК (`GARDENER_MEMBER`) | собственные участки/начисления, платежи, показания, документы, собрания/голосование, обращения | право голоса дополнительно зависит от активного членства, полной оплаты пая и снимка допуска на дату собрания |
| Председатель (`CHAIRMAN`) | операционные кабинеты, управление собраниями/повестками, протоколы, обращения, календарь, публикации, модерирование | не получает автоматически бухгалтерские, ревизионные и технические полномочия; сделки/расходы ограничены Уставом и сметой |
| Правление (`BOARD`) | управление участками/проверка прав, чтение финансов, решения/протоколы собраний, календарь, обращения, бюджетные разделы | коллегиальный орган; не подменяет Общее собрание; финансовые записи read-only в текущей матрице; учитывать кворум п. 10.12 |
| Бухгалтер (`ACCOUNTANT`) | начисления, пени, ручное подтверждение платежей, фискализация, выгрузки 1С/Контур, фактические данные бюджета | техническая роль не заменяет утверждённую смету/первичные документы и решения компетентных органов |
| Ревизор (`AUDITOR`) | аудит, чтение финансов/договоров/источников, загрузка акта ревизии | контрольная функция, не редактирование бухгалтерских проводок и начислений |
| Администратор (`ADMIN`) | техническое управление аккаунтами/ролями/интеграциями, чтение кабинетов и audit, документы | комментарии в коде прямо отделяют технического администратора от юридических/финансовых операций; не давать ADMIN права председателя/бухгалтера/ревизора автоматически. Полный доступ к кабинетам — только у одного уполномоченного ADMIN согласно требованию проекта |

**Проверки, обязательные до приёмки:** пользователь с несколькими ролями; изменение activeRole; истёкшее назначение; отменённое назначение; председатель без действующего решения; член без полностью оплаченного пая; правообладатель без членства; участок с несколькими tenure/историей; пользователь без участка; запрос чужого documentId/paymentId/conversationId. Позитивные проверки UI не заменяют отрицательные API-тесты.

## 4. API и Prisma: найденная серверная поверхность

В `apps/api/src/index.ts` обнаружено более 130 явных Fastify-маршрутов. Они не являются доказательством, что каждая кнопка фронтенда корректно вызывает соответствующий маршрут, поэтому на этапе C добавляется трассировка UI → endpoint → service → model → permission → test.

| Домен | Ключевые endpoint-группы | Основные Prisma модели |
|---|---|---|
| Регистрация/сессии/MFA/ЭСИА | `/api/auth/*`, `/api/admin/registration-requests/*` | RegistrationRequest, VerificationCode, User, UserRole, RevokedSession, MfaRecoveryCode, MfaLoginChallenge |
| Назначение полномочий/членство | `/api/role-appointments/*`, `/api/admin/role-appointments/*`, `/api/admin/memberships/*` | RoleAppointment, StaffAcknowledgement, BoardTerm, CooperativeMembership |
| Реестр участков | `/api/plots/*` | Plot, PlotTenure, PlotStatusHistory |
| Начисления/электроэнергия | `/api/billing/*` | TariffVersion, Charge, PenaltyCalculationLog, Meter, MeterReading |
| Платежи/выписки/эквайринг | `/api/payments/*` | Payment, PaymentAllocation, LedgerEntry, LedgerLine, IdempotencyRecord |
| Собрания/голосования | `/api/meetings/*` | Meeting, MeetingEligibilitySnapshot, AgendaItem, Ballot |
| Документы/OCR | `/api/documents/*` | Document, DocumentVersion |
| Обращения/претензии | `/api/appeals/*`, `/api/claims/*` | Ticket, Document, DocumentVersion |
| Общий чат/форум/личные сообщения | `/api/chat/*`, `/api/forum/*`, `/api/private-chats/*` | ChatChannel, ChatMessage, ForumReply, ForumTopicLike, PrivateConversation, PrivateConversationMember, PrivateMessage, PrivateMessageAttachment, PrivateMessageReaction |
| Календарь/публичная страница | `/api/calendar/*`, `/api/public/landing`, `/api/admin/landing/*` | CalendarEvent, PublicLandingSection |
| Согласия ПДн | `/api/privacy/*`, `/api/admin/privacy/consents/*` | OfficialPersonalDataConsent, ConsentOperatorProfile, ConsentPurpose, ConsentRecord, ConsentWithdrawal |
| Аудит | `/api/audit` | AuditLog |
| 1С/Контур | `/api/integrations/*` | IntegrationBatch |
| Звонки/LiveKit | `/api/calls/*`, `/api/public/calls/*` | Meeting, ChatChannel, PrivateConversationMember; отдельная модель комнаты не требуется для выдачи токена |
| ИИ-помощник | `/api/assistant/*`, `/api/public/ai/assistant` | источник знаний/контекст зависит от сервисов и прав; отдельная сквозная проверка источников обязательна |

В Prisma schema найдено **55 моделей**. Полный список: RegistrationRequest, VerificationCode, User, UserRole, Plot, PlotStatusHistory, PlotTenure, CooperativeMembership, BoardTerm, ExemptionRule, TariffVersion, Meter, MeterReading, Charge, PenaltyCalculationLog, Payment, PaymentAllocation, LedgerEntry, LedgerLine, IntegrationBatch, Meeting, MeetingEligibilitySnapshot, AgendaItem, Ballot, Document, DocumentVersion, CalendarEvent, ChatChannel, ChatMessage, Ticket, AuditLog, PublicLandingSection, MaxBindingChallenge, MaxConversationLink, PublicGuestMessage, ForumReply, ForumTopicLike, RoleAppointment, StaffAcknowledgement, OfficialPersonalDataConsent, IdempotencyRecord, RevokedSession, MfaRecoveryCode, MfaLoginChallenge, PrivateConversation, PrivateConversationMember, PrivateMessage, PrivateMessageAttachment, PrivateMessageReaction, MessengerBindingChallenge, MessengerConversationLink, ConsentOperatorProfile, ConsentPurpose, ConsentRecord, ConsentWithdrawal.

## 5. Сводка подтверждённых разрывов

| Приоритет | Разрыв / факт в коде | Статус | Что требуется в этапе C |
|---|---|---|---|
| P0 | `main.tsx` задаёт Ant Design primary/link как синие `#0286CC/#0074B8/#005F96`; CSS root содержит те же синие токены; favicon и OG остаются синие/зелёные; manifest theme_color синий | подтверждено исходниками | одна палитра teal/ochre для всех экранов, кнопок, ссылок, иконок, favicon, OG, manifest; CI запрет старой палитры |
| P0 | `pdn-operator-config.ts` имеет пустые значения по умолчанию и пустой список целей; `pdnOperatorConfigured()` возвращает false, пока все 10 полей и непустой JSON целей не заданы | подтверждено исходниками | передавать 11 PDN-параметров из GitHub Environment в защищённый VPS `.env`; не включать сбор согласий при неполном профиле; проверять наличие без печати значений |
| P0 | `deploy-dual.yml` передаёт на VPS AI/MCP-параметры, но не передаёт 11 PDN-параметров и не переносит LiveKit credentials из GitHub Environment; Compose требует LIVEKIT_API_KEY/SECRET/URL | подтверждено исходниками; наличие в текущем VPS .env не проверялось | безопасный атомарный merge env; диагностировать только present/missing; не перетирать ранее сохранённые значения пустыми |
| P1 | Compose использует `CAM_FIRE_RTSP_URL`, а запрос пользователя указан как `CAMERA_FIRE_GATE_RTSP_URL`; такого имени в Compose нет. Для центральной камеры используется `CAM_CENTRAL_RTSP_URL` | подтверждено исходниками | принять оба варианта имени как совместимые aliases; проверить фактический fire RTSP endpoint без вывода URL/паролей |
| P1 | В App.tsx существует local-only режим `LocalCabinet`; компонент хранит устаревшие данные/черновики в localStorage и использует local snapshot/overlay. В API-режиме основной портал открывает отдельные API-компоненты; static/dev fallback не является общей базой | подтверждено исходниками; production API mode не использует LocalCabinet | убрать local/demo cabinet из пользовательского маршрута; оставить статическую публикацию только read-only; запретить success UI при локальном сохранении официальных данных |
| P1 | ForumPage в App.tsx содержит localStorage fallback при `!USE_API`; PublicCommunity в static режиме читает local snapshots и локальные ответы | подтверждено исходниками; fallback не равен production API | static App теперь не открывает LocalCabinet, а публичные чат/форум/сообщество показываются только в API-режиме; static публикация содержит ссылку на динамический портал |
| P1 | `ClaimsPanel` и `AppealsPage`, а также legacy LocalCabinet и отдельные API-кабинеты дают пересекающиеся точки входа | вероятное дублирование UI, не доказано дублирование БД | унифицировать навигацию и маршруты; определить единый workflow «обращение» vs «претензия», не объединяя разные юридические процессы без проверки |
| P1 | В API есть маршруты по всем основным доменам, но пока нет полного проверяемого реестра «каждая кнопка → endpoint → service → Prisma → permission» | пробел трассировки/приёмки | автоматизированный UI/API coverage manifest + e2e по всем ролям |
| P1 | WebSocket deploy probe завершился failure после успешного API health/DB/realtime checks в run 52112327091; публичный acceptance был skipped | production-проверка не пройдена | вывести реальный статус/ошибку handshake; проверить Origin, Host, TLS и ожидаемый 401 от анонимного запроса; не ослаблять авторизацию |
| P2 | PR #189 открыт и не слит; его дизайн-lock заявлен в PR, но фактический main всё ещё содержит синие токены. PR #187 тоже открыт с исходной инвентаризацией | подтверждено | не полагаться на открытый PR как на production-код; переносить нужные изменения в один согласованный PR C без параллельного deploy |
| P2 | 1С/Контур и эквайринг имеют интерфейсы/адаптеры, но наличие endpoint/enum не подтверждает реальные credentials, договор и end-to-end webhook | конфигурация/production не подтверждены | показывать `not_configured` при отсутствии настройки; отдельные sandbox/live проверки |
| P2 | Результат CI не равен production приемке; в последнем VPS run публичный acceptance не запустился из-за failure предыдущего шага | подтверждено | после будущего разрешённого выпуска — health/readiness, public routes, charter PDF, dynamic API, login and role flows |

**О кнопках:** на основании текущей инвентаризации нельзя честно заявить, что конкретная кнопка «оторвана» от API, пока не выполнена трассировка обработчика. На данный момент подтверждены локальные fallback-ветки и неполная приёмка; список точечно неподключённых кнопок должен формироваться из полного анализа каждого компонента и e2e-прохождения, а не догадкой.

## 6. PDN: подтверждённость значений

В коде требуются переменные:

`PDN_OPERATOR_NAME`, `PDN_OPERATOR_INN`, `PDN_OPERATOR_OGRN`, `PDN_OPERATOR_ADDRESS`, `PDN_OPERATOR_CONTACT`, `PDN_RESPONSIBLE`, `PDN_OPERATOR_RETENTION`, `PDN_PROCESSORS`, `PDN_CONSENT_DATA_CATEGORIES`, `PDN_CONSENT_OPERATIONS`, `PDN_CONSENT_PURPOSES_JSON`.

По ранее сверенным материалам подтверждены полное наименование, ИНН 7720352009 и ОГРН 1167746829579. Юридический адрес/контакт требуют повторной сверки с актуальной выпиской ЕГРЮЛ; ответственное лицо, срок хранения, обработчики, категории данных, операции и цели обработки не следует придумывать. До утверждения этих параметров согласие не должно показывать фиктивно заполненный профиль оператора.

## 7. Проверка WebSocket deploy run

Run `52112327091`: CI build/typecheck и DB checks завершились успешно; VPS deployment пересобрал и запустил только API + web; внутренние API health checks сообщили, что PostgreSQL и realtime bus connected. Шаг WebSocket edge probe завершился с exit code 1; публичная проверка главной/данных/Устава/помощника была пропущена. Текущий shell capture не печатает фактический HTTP status/ошибку handshake при ненулевом exit code, поэтому точная причина пока не доказана. В C исправить диагностирование, не менять правила аутентификации и принимать только ожидаемый анонимный отказ после корректного WS upgrade-запроса.

## 8. Итог A/B и критерии перехода к C

**Что уже есть:** 26 разделов UI; более 130 явных Fastify routes; 55 Prisma models; семь технических ролей; 33 migration-файла; API-сервисы для участков, биллинга, платежей/выписок, собраний/голосований, документов, обращений, чатов, ПДн, LiveKit и интеграций.

**Что не доказано:** реальная готовность всех пользовательских сценариев на production, корректность фактических данных рабочей БД, подключение эквайринга/1С/Контур/внешних мессенджеров, активный профиль оператора ПДн, рабочие fire/central RTSP потоки и сквозная работа realtime через Caddy.

**Этап C в одном PR:** единая тема и бренд; исключение локальных кабинетов из пользовательского static пути; единая трассировка UI/API/RBAC; безопасная передача env-параметров без печати значений; корректная проверка Caddy WebSocket; совместимость имени RTSP-переменной; тесты по ролям и основным пользовательским сценариям. PR не запускает production deploy и не выполняет production migrations.


## 9. Дополнительная проверка интерфейсных прав и исправление (27.12.2026)

При повторной трассировке `App.tsx` обнаружены два UX/RBAC-разрыва, исправленные в PR #192:

1. Навигация фильтровалась по разрешениям назначенных ролей, но переходы через внутренние события/быстрые действия могли временно установить `page` в раздел, которого нет в доступной навигации. Серверные API оставались защищены, поэтому подтверждённой утечки данных не было; однако интерфейс не имел единого барьера на уровне рендера. Добавлена проверка `canOpenCurrentPage` непосредственно перед рендером страницы. Неавторизованный переход теперь показывает отказ, а не запускает компонент с запросом к закрытому endpoint.
2. Сбор согласий оператора определял наличие административных функций по `activeRole === 'ADMIN'`, хотя модель авторизации аддитивна по всем назначенным ролям. Исправлено на проверку назначенной роли ADMIN (`assignedRoles.includes('ADMIN')`). Это сохраняет технический доступ уполномоченного ADMIN при выборе другого кабинета и не выдаёт ADMIN пользователю без такого назначения.

В `verify-platform-brand.mjs` добавлены регрессионные проверки обоих условий. CI обязан проверять не только цвета/статический режим, но и эти интерфейсные границы.

### Текущая матрица подтверждения

| Контур | Что подтверждено | Что остаётся проверить |
|---|---|---|
| Навигация и отображение страниц | Видимость меню рассчитывается по union назначенных ролей; теперь рендер страницы дополнительно проверяет доступный пункт навигации | Браузерные E2E для каждой роли и прямых переходов/событий |
| API authorization | Серверный `requirePermission` проверяет назначенные роли; admin actions используют отдельную проверку platform admin; бизнес-сервисы биллинга проверяют отдельные permissions | Полный отрицательный API-набор для каждого изменяющего endpoint и чужих object IDs |
| Членство и голосование | Нечлен не получает `meetings:read/vote`; для голосования предусмотрены серверные снимки допуска, активное членство и проверка пая | Интеграционные отрицательные тесты: не член, неоплаченный пай, истёкший снимок, повторный ballot |
| Документы и личные сообщения | Компоненты используют серверные API; документные маршруты требуют `docs:read/write` и дополнительные права на отдельные виды загрузок; приватные диалоги имеют отдельные методы | Полный набор тестов на IDOR для document/payment/conversation/attachment IDs |
| Платежи и бухгалтерия | `billing:write`, `billing:penalties`, `payments:confirm_manual` и `receipts:fiscalize` разведены по ролям; ADMIN и BOARD не получают бухгалтерскую запись | Сквозные тесты с тестовым платёжным провайдером; production acquiring не подтверждён |
| Внешние интеграции | API возвращает `not_configured` при отсутствии обязательных параметров; административное управление требует `integrations:manage` | Sandbox/live handshake 1С, Контур и эквайринга с действующими credentials и договорами |

**Граница утверждения:** исправление UI-барьера не заменяет серверную авторизацию; обе границы должны оставаться независимыми. Пять ранее успешных workflow подтверждают CI на предыдущем SHA, но после новых коммитов требуется новый полный запуск CI. PR не слит, production не менялся.
