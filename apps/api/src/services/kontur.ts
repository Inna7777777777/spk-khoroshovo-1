export function konturStatus() {
  const configured = Boolean(process.env.KONTUR_API_URL && process.env.KONTUR_API_KEY && process.env.KONTUR_ORG_ID);
  return { status: configured ? 'configured' : 'not_configured', canReadReports: configured, signingKeyStored: false };
}
export async function readKonturReports(): Promise<{ status: string; reports: unknown[]; message?: string }> {
  if (konturStatus().status === 'not_configured') return { status: 'not_configured', reports: [], message: 'Контур.Экстерн не подключён: заполните KONTUR_API_URL, KONTUR_API_KEY и KONTUR_ORG_ID в серверном окружении.' };
  const response = await fetch(process.env.KONTUR_API_URL!.replace(/\\/$/, '') + '/reports?organizationId=' + encodeURIComponent(process.env.KONTUR_ORG_ID!), { headers: { Authorization: 'Bearer ' + process.env.KONTUR_API_KEY, Accept: 'application/json' } });
  if (!response.ok) return { status: 'error', reports: [], message: 'Контур.Экстерн вернул HTTP ' + response.status };
  const payload = await response.json() as unknown;
  return { status: 'connected', reports: Array.isArray(payload) ? payload : ((payload as { reports?: unknown[] })?.reports ?? []) };
}
export async function syncKontur(): Promise<{ status: string; reports: unknown[]; message?: string }> { return readKonturReports(); }
