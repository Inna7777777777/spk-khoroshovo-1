import { dataAdapter } from './dataAdapter';

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

/** Единая точка API-доступа. JWT передаётся сервером в HttpOnly cookie. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await dataAdapter.request<T>(path, init);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'API_ERROR';
    const status = message === 'SESSION_EXPIRED' ? 401 : message === 'ACCESS_DENIED' ? 403 : 0;
    throw new ApiError(status, message);
  }
}
