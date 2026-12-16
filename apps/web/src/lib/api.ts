export class ApiError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}
const API_BASE_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const apiRoot = API_BASE_URL || '/api';
  const relativePath = path.startsWith('/api/') ? path.slice(5) : path.replace(/^\//, '');
  const endpoint = `${apiRoot}/${relativePath}`;
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(endpoint, { ...init, credentials: 'include', headers });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { message?: string; error?: string } | null;
    throw new ApiError(response.status, body?.message ?? body?.error ?? ('HTTP ' + response.status));
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
