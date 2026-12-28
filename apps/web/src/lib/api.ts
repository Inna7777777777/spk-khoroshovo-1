import { dataAdapter } from './dataAdapter';
import { apiErrorCode, apiErrorMessage, apiErrorStatus } from './apiErrors';

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

export { MEMBER_ACCESS_MESSAGE } from './apiErrors';

export function getApiErrorMessage(error: unknown, fallback = 'Не удалось выполнить запрос'): string {
  return apiErrorMessage(apiErrorCode(error), error instanceof Error ? error.message : fallback);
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
    const code = apiErrorCode(error) || 'API_ERROR';
    const status = apiErrorStatus(error) ?? (code === 'SESSION_EXPIRED' || code === 'UNAUTHENTICATED' ? 401 : code === 'ACCESS_DENIED' || code.startsWith('FORBIDDEN_') ? 403 : /^HTTP_\d+$/.test(code) ? Number(code.slice(5)) : 0);
    throw new ApiError(status, apiErrorMessage(code, error instanceof Error ? error.message : 'Не удалось выполнить запрос'));
  }
}
