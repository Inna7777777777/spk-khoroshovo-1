export const MEMBER_ACCESS_MESSAGE = 'Доступ к чату участников и звонкам открывается после подтверждения вашего участка правлением СПК. Вы можете написать в открытый гостевой чат или отправить обращение';

export const API_ERROR_MESSAGES: Record<string, string> = {
  ACCESS_DENIED: MEMBER_ACCESS_MESSAGE,
  UNAUTHENTICATED: 'Войди в личный кабинет, чтобы продолжить.',
  SESSION_EXPIRED: 'Сессия завершилась. Войди в личный кабинет ещё раз.',
  INVALID_CREDENTIALS: 'Неверный логин или пароль.',
  NETWORK_UNAVAILABLE: 'Не удалось связаться с сервером. Проверь подключение и повтори попытку.',
  API_OPERATION_UNAVAILABLE_IN_STATIC_MODE: 'Эта операция доступна только на рабочем сайте, не в локальном просмотре.',
  PDN_CONSENT_REQUIRED: 'Для изменения этих сведений необходимо подтвердить согласие на обработку персональных данных.',
  PLOT_IMPORT_VALIDATION_FAILED: 'В импортируемом файле есть ошибки. Исправь строки, указанные в предпросмотре, и повтори импорт.',
  PLOT_IMPORT_FILE_REQUIRED: 'Выбери файл реестра CSV или XLSX.',
  PLOT_IMPORT_HEADERS_INVALID: 'В файле отсутствуют обязательные столбцы шаблона реестра.',
  PLOT_TRANSFER_INPUT_INVALID: 'Для передачи участка укажи ФИО, телефон, дату и номер решения правления.',
  PLOT_TRANSFER_USER_MUST_REGISTER: 'Правообладатель должен самостоятельно зарегистрироваться и подтвердить согласие на обработку персональных данных.',
  PLOT_TRANSFER_NAME_MISMATCH: 'ФИО не совпадает с данными зарегистрированной учётной записи. Проверь сведения.',
  PLOT_TRANSFER_DATE_INVALID: 'Дата решения должна быть корректной и не может быть в будущем.',
  PLOT_OWNER_CONFIRMATION_INPUT_INVALID: 'Для подтверждения правообладателя укажи дату и номер решения правления.',
  PLOT_OWNER_ALREADY_LINKED: 'Этот участок уже связан с учётной записью.',
  PLOT_OWNER_DETAILS_REQUIRED: 'В реестре отсутствуют ФИО или телефон правообладателя. Сначала проверь исходные документы.',
  PLOT_OWNER_STATUS_INVALID: 'Подтверждение возможно только для участка с уже указанным правообладателем и статусом члена или правообладателя без членства.',
  PLOT_OWNER_TENURE_ALREADY_ACTIVE: 'Для участка уже существует действующая запись о праве. Требуется проверка реестра.',
  PLOT_OWNER_MUST_REGISTER: 'Правообладатель должен самостоятельно создать учётную запись.',
  PLOT_NOT_FOUND: 'Участок не найден в реестре.',
  PLOT_NOT_UNASSIGNED: 'Этот участок уже распределён или требует проверки правления.',
  MEMBERSHIP_CONFIRMATION_REQUIRED: 'Сначала правление должно подтвердить членство.',
  DOCUMENT_NOT_FOUND: 'Документ не найден или у тебя нет доступа к нему.',
  DOCUMENT_CONTENT_NOT_FOUND: 'Файл документа отсутствует в хранилище.',
  DOCUMENT_EXTENSION_NOT_ALLOWED: 'Разрешены только поддерживаемые форматы документов.',
  DOCUMENT_MIME_MISMATCH: 'Тип файла не соответствует его расширению.',
  DOCUMENT_SIZE_OR_ENCODING_INVALID: 'Файл пустой, слишком большой или повреждён при передаче.',
  ASSISTANT_NOT_CONFIGURED: 'ИИ-помощник пока не подключён. Администратору нужно проверить настройки провайдера.',
  ASSISTANT_RATE_LIMITED: 'Слишком много запросов. Попробуй немного позже.',
  IDEMPOTENCY_KEY_REQUIRED_OR_INVALID: 'Не удалось безопасно отправить запрос. Обнови страницу и повтори действие.',
  IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST: 'Данные запроса изменились при повторной отправке. Обнови страницу и проверь результат операции.',
  INVALID_CONTRIBUTION_FACTOR: 'Коэффициент взноса не прошёл проверку. Проверь площадь участка и основание расчёта по Уставу.',
  PLOT_CHANGE_REQUIRES_APPROVED_WORKFLOW: 'Правообладатель, членство и статус участка изменяются только через утверждённую процедуру по документам и решению правления.',
  PLOT_IMPORT_OWNER_REQUIRES_APPROVED_WORKFLOW: 'Нельзя импортировать нового правообладателя из CSV. Сначала человек регистрируется и подтверждает согласие, затем оформляется передача по решению правления.',
  PLOT_IMPORT_OWNERSHIP_CHANGE_REQUIRES_APPROVED_WORKFLOW: 'CSV не может менять правообладателя, членство или статус существующего участка. Используй отдельную процедуру с документами.',
  INFRASTRUCTURE_USE_REQUIRES_INDIVIDUAL_CONTRACT: 'Инфраструктурное начисление нельзя формировать автоматически: сначала должен быть зарегистрирован индивидуальный договор.',
  MEDIA_ACCESS_DENIED: 'Нет действующей сессии или разрешения на просмотр этого видеопотока.',
  MEDIA_AUTH_NOT_CONFIGURED: 'Защищённый доступ к видеопотокам не настроен на сервере.',
  LIVEKIT_CONFIGURATION_MISSING: 'LiveKit не настроен на сервере. Администратору нужно проверить ключи и адрес медиасервера.',
  LIVEKIT_URL_INVALID: 'Адрес LiveKit должен быть базовым WSS-адресом без дополнительного пути /rtc.',
  LIVEKIT_INTERNAL_URL_INVALID: 'Внутренний адрес LiveKit некорректен. Администратору нужно проверить конфигурацию сервера.',
  LIVEKIT_API_SECRET_TOO_SHORT: 'Секрет LiveKit имеет недопустимую длину. Администратору нужно проверить настройки.',
  LIVEKIT_SERVICE_UNAVAILABLE: 'Медиасервер LiveKit временно не отвечает. Попробуй позже.',
  DOCUMENT_APPROVAL_REQUIRES_BOARD_AUTHORITY: 'Подтвердить документ могут только председатель или член правления с соответствующими полномочиями.',
  DOCUMENT_MUST_BE_IN_REVIEW_BEFORE_APPROVAL: 'Сначала переведи документ на рассмотрение правления.',
  DOCUMENT_WORKFLOW_TRANSITION_INVALID: 'Для этой роли недоступен выбранный этап согласования документа.',
  DOCUMENT_WORKFLOW_STAGE_REQUIRES_CHAIRMAN: 'Подписание и архивирование документов доступны только председателю правления.',
  DOCUMENT_MUST_BE_APPROVED_BEFORE_SIGNING: 'Сначала документ должен быть утверждён правлением.',
  DOCUMENT_MUST_BE_APPROVED_BEFORE_ARCHIVING: 'Нельзя архивировать документ до утверждения правлением.',
  DOCUMENT_APPROVAL_CANNOT_BE_REVOKED_HERE: 'Утверждённый документ нельзя вернуть на рассмотрение этой командой.',
  FORBIDDEN_DOCUMENT_IMPORT: 'У твоей учётной записи нет прав на импорт документов.',
  FORBIDDEN_DOCUMENTS_WRITE: 'У твоей учётной записи нет прав на загрузку документов.',
  FORBIDDEN_DOCUMENTS_MANAGE: 'У твоей учётной записи нет прав на изменение метаданных документов.',
  FORBIDDEN_LANDING_SECTION: 'У твоей учётной записи нет прав на изменение этого раздела портала.',
  CONSENT_OPERATOR_FIELDS_REQUIRED: 'Реквизиты оператора частично заполнены автоматически. Проверь данные СПК и сохрани профиль повторно.',
  CONSENT_OPERATOR_REVIEW_REQUIRED: 'Для активации профиля укажи фактического ответственного за обработку персональных данных и документ о его назначении.',
  CONSENT_OPERATOR_REQUISITES_INVALID: 'Проверь ИНН и ОГРН оператора: указанные реквизиты не прошли проверку формата.',
};

export function apiErrorMessage(code: string, fallback = 'Не удалось выполнить запрос'): string {
  if (API_ERROR_MESSAGES[code]) return API_ERROR_MESSAGES[code];
  if (fallback && fallback !== code && fallback !== 'Не удалось выполнить запрос') return fallback;
  return (/^[A-Z][A-Z0-9_]*$/.test(code) ? 'Не удалось выполнить операцию. Проверь данные и повтори попытку.' : code) || fallback;
}

export function apiErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof (error as {code?:unknown}).code === 'string') return (error as {code:string}).code;
  return error instanceof Error ? error.message : '';
}

export function apiErrorStatus(error: unknown): number | undefined {
  if (error && typeof error === 'object' && 'status' in error && typeof (error as {status?:unknown}).status === 'number') return (error as {status:number}).status;
  return undefined;
}