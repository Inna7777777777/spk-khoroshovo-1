export const MEMBER_ACCESS_MESSAGE = 'Доступ к чату участников и звонкам открывается после подтверждения вашего участка правлением СПК. Вы можете написать в открытый гостевой чат или отправить обращение';

export const API_ERROR_MESSAGES: Record<string, string> = {
  ACCESS_DENIED: MEMBER_ACCESS_MESSAGE,
  UNAUTHENTICATED: 'Войди в личный кабинет, чтобы продолжить.',
  IDEMPOTENCY_KEY_REQUIRED_OR_INVALID: 'Не удалось безопасно отправить запрос. Обнови страницу и повтори действие.',
  IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST: 'Данные запроса изменились при повторной отправке. Обнови страницу и проверь результат операции.',
  INVALID_CONTRIBUTION_FACTOR: 'Коэффициент взноса не прошёл проверку. Проверь площадь участка и основание расчёта по Уставу.',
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
  return API_ERROR_MESSAGES[code] ?? ((/^[A-Z][A-Z0-9_]*$/.test(code) ? 'Не удалось выполнить операцию. Проверь данные и повтори попытку.' : code) || fallback);
}

export function apiErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof (error as {code?:unknown}).code === 'string') return (error as {code:string}).code;
  return error instanceof Error ? error.message : '';
}

export function apiErrorStatus(error: unknown): number | undefined {
  if (error && typeof error === 'object' && 'status' in error && typeof (error as {status?:unknown}).status === 'number') return (error as {status:number}).status;
  return undefined;
}