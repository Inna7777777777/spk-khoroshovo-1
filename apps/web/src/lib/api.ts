import { dataAdapter } from './dataAdapter';

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

export const MEMBER_ACCESS_MESSAGE = 'Доступ к чату участников и звонкам открывается после подтверждения вашего участка правлением СПК. Вы можете написать в открытый гостевой чат или отправить обращение';

const API_ERROR_MESSAGES: Record<string, string> = {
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

export function getApiErrorMessage(error: unknown, fallback = 'Не удалось выполнить запрос'): string {
  const code = error instanceof Error ? error.message : '';
  return (API_ERROR_MESSAGES[code] ?? (/^[A-Z][A-Z0-9_]*$/.test(code) ? 'Не удалось выполнить операцию. Проверь данные и повтори попытку.' : code)) || fallback;
}

const pendingIdempotencyKeys = new Map<string, string>();

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Единая точка API-доступа. JWT передаётся сервером в HttpOnly cookie. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    const method = (init.method ?? 'GET').toUpperCase();
    const normalizedPath = path.replace(/^\/+|\/+$/g, '').split('?')[0] ?? '';
    const needsIdempotency = ['POST', 'PUT', 'PATCH'].includes(method);
    let fingerprint = '';
    let requestInit = init;
    if (needsIdempotency) {
      const body = typeof init.body === 'string' ? init.body : '';
      fingerprint = method + ':' + normalizedPath + ':' + (typeof init.body === 'string' ? body : createIdempotencyKey());
      const key = pendingIdempotencyKeys.get(fingerprint) ?? createIdempotencyKey();
      pendingIdempotencyKeys.set(fingerprint, key);
      const headers = new Headers(init.headers);
      headers.set('Idempotency-Key', key);
      requestInit = { ...init, headers };
    }
    const result = await dataAdapter.request<T>(path, requestInit);
    if (fingerprint) pendingIdempotencyKeys.delete(fingerprint);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'API_ERROR';
    const status = message === 'SESSION_EXPIRED' || message === 'UNAUTHENTICATED' ? 401 : message === 'ACCESS_DENIED' || message.startsWith('FORBIDDEN_') ? 403 : /^HTTP_\d+$/.test(message) ? Number(message.slice(5)) : 0;
    throw new ApiError(status, API_ERROR_MESSAGES[message] ?? message);
  }
}
