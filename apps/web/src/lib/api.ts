export class ApiError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const endpoint = path.startsWith('/api/') ? path : '/api/' + path.replace(/^\//, '');
  const response = await fetch(endpoint, { ...init, credentials: 'include', headers: { 'Content-Type': 'application/json', ...init.headers } });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { message?: string; error?: string } | null;
    throw new ApiError(response.status, body?.message ?? body?.error ?? ('HTTP ' + response.status));
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
