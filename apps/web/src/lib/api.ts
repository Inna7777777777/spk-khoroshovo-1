import { dataAdapter } from './dataAdapter';

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

export const MEMBER_ACCESS_MESSAGE = 'Доступ к чату участников и звонкам открывается после подтверждения вашего участка правлением СПК. Вы можете написать в открытый гостевой чат или отправить обращение';

const API_ERROR_MESSAGES: Record<string, string> = {
  ACCESS_DENIED: MEMBER_ACCESS_MESSAGE,
  CONSENT_OPERATOR_FIELDS_REQUIRED: 'Реквизиты оператора частично заполнены автоматически. Проверь данные СПК и сохрани профиль повторно.',
  CONSENT_OPERATOR_REVIEW_REQUIRED: 'Для активации профиля укажи фактического ответственного за обработку персональных данных и документ о его назначении.',
  CONSENT_OPERATOR_REQUISITES_INVALID: 'Проверь ИНН и ОГРН оператора: указанные реквизиты не прошли проверку формата.',
  IDEMPOTENCY_KEY_REQUIRED_OR_INVALID: 'Не удалось сформировать ключ безопасного повтора операции. Повтори действие.',
  INVALID_CONTRIBUTION_FACTOR: 'Коэффициент участка должен быть числом от 0,0001 до 100 с точностью до четырёх знаков.',
};

export function getApiErrorMessage(error: unknown, fallback = 'Не удалось выполнить запрос'): string {
  const code = error instanceof Error ? error.message : '';
  return (API_ERROR_MESSAGES[code] ?? code) || fallback;
}

const idempotentMutationPaths = [
  /^role-appointments\/mine$/,
  /^admin\/role-appointments$/,
  /^admin\/role-appointments\/[^/]+\/(?:approve|reject|revoke)$/,
  /^admin\/registration-requests\/[^/]+\/(?:approve|reject)$/,
  /^privacy\/staff-acknowledgements$/,
  /^privacy\/own-data-consent$/,
  /^privacy\/own-data-consent\/withdraw$/,
  /^privacy\/consents$/,
  /^privacy\/consents\/[^/]+\/withdraw$/,
  /^admin\/privacy\/consents\/purposes$/,
  /^admin\/privacy\/consents\/purposes\/[^/]+\/activate$/,
  /^documents\/upload$/,
];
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
    const needsIdempotency = method === 'POST' && idempotentMutationPaths.some(pattern => pattern.test(normalizedPath));
    let fingerprint = '';
    let requestInit = init;
    if (needsIdempotency) {
      const body = typeof init.body === 'string' ? init.body : '';
      fingerprint = method + ':' + normalizedPath + ':' + body;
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
    const status = message === 'SESSION_EXPIRED' ? 401 : message === 'ACCESS_DENIED' ? 403 : 0;
    throw new ApiError(status, API_ERROR_MESSAGES[message] ?? message);
  }
}
