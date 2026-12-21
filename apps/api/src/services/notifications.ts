export type NotificationEvent =
  | 'registration.submitted'
  | 'registration.decided'
  | 'security.incident';

export type NotificationInput = {
  event: NotificationEvent;
  entityId?: string;
  summary: string;
};

export type NotificationDelivery = { channel: 'webhook'|'smtp'; status: 'sent'|'failed'|'not_configured' };

const timeoutMs = () => {
  const parsed = Number(process.env.NOTIFICATIONS_TIMEOUT_MS ?? 5000);
  return Number.isInteger(parsed) && parsed >= 100 && parsed <= 30000 ? parsed : 5000;
};

function safeSummary(value: string): string {
  return value.replace(/[\r\n\t]+/g, ' ').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]').replace(/\+?\d[\d\s().-]{6,}\d/g, '[phone]').replace(/[^\p{L}\p{N} .,;:!?()_\-\[\]]/gu, '').slice(0, 240);
}

async function deliverWebhook(input: NotificationInput): Promise<NotificationDelivery> {
  const url = process.env.NOTIFICATIONS_WEBHOOK_URL?.trim();
  if (!url) return { channel: 'webhook', status: 'not_configured' };
  try {
    const parsed = new URL(url);
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('WEBHOOK_URL_INVALID');
    if (parsed.protocol !== 'https:' && !['localhost','127.0.0.1','[::1]'].includes(parsed.hostname)) throw new Error('WEBHOOK_URL_HTTPS_REQUIRED');
    const response = await fetch(parsed, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(process.env.NOTIFICATIONS_WEBHOOK_TOKEN ? { authorization: `Bearer ${process.env.NOTIFICATIONS_WEBHOOK_TOKEN}` } : {}),
      },
      body: JSON.stringify({ event: input.event, entityId: input.entityId ?? null, summary: safeSummary(input.summary), occurredAt: new Date().toISOString() }),
      signal: AbortSignal.timeout(timeoutMs()),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`WEBHOOK_HTTP_${response.status}`);
    }
    return { channel: 'webhook', status: 'sent' };
  } catch (error) {
    const code = error instanceof Error && /^WEBHOOK_HTTP_\d{3}$/.test(error.message) ? error.message : error instanceof Error && error.name === 'TimeoutError' ? 'TIMEOUT' : 'DELIVERY_FAILED';
    console.warn(JSON.stringify({ component: 'notification', channel: 'webhook', event: input.event, status: 'failed', code }));
    return { channel: 'webhook', status: 'failed' };
  }
}

async function deliverSmtp(input: NotificationInput): Promise<NotificationDelivery> {
  const host = process.env.SMTP_HOST?.trim();
  const from = process.env.SMTP_FROM?.trim();
  const to = process.env.NOTIFICATIONS_TO?.trim();
  if (!host || !from || !to) return { channel: 'smtp', status: 'not_configured' };
  let closeTransport: (() => void) | undefined;
  try {
    const nodemailer = await import('nodemailer');
    const transport = nodemailer.default.createTransport({
      host, port: Number(process.env.SMTP_PORT || 587), secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER && process.env.SMTP_PASSWORD ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
      connectionTimeout: timeoutMs(), greetingTimeout: timeoutMs(), socketTimeout: timeoutMs(),
    });
    closeTransport = () => transport.close();
    await transport.sendMail({ from, to, subject: `СПК: ${input.event}`, text: `Событие: ${input.event}\nИдентификатор: ${input.entityId ?? 'не указан'}\nОписание: ${safeSummary(input.summary)}` });
    return { channel: 'smtp', status: 'sent' };
  } catch (error) {
    const code = error instanceof Error && 'code' in error && typeof (error as {code?:unknown}).code === 'string' ? String((error as {code:string}).code).slice(0,32) : 'DELIVERY_FAILED';
    console.warn(JSON.stringify({ component: 'notification', channel: 'smtp', event: input.event, status: 'failed', code }));
    return { channel: 'smtp', status: 'failed' };
  } finally {
    try { closeTransport?.(); } catch { /* cleanup must not escape the best-effort boundary */ }
  }
}

/** Best-effort delivery: external channel failures are never allowed to reject the caller's DB workflow. */
export async function sendExternalNotification(input: NotificationInput): Promise<NotificationDelivery[]> {
  const provider = (process.env.NOTIFICATIONS_PROVIDER ?? 'disabled').trim().toLowerCase();
  const safeInput = { ...input, summary: safeSummary(input.summary) };
  if (provider === 'webhook') return [await deliverWebhook(safeInput)];
  if (provider === 'smtp') return [await deliverSmtp(safeInput)];
  if (provider === 'both' || provider === 'hybrid') return await Promise.all([deliverWebhook(safeInput), deliverSmtp(safeInput)]);
  return [{ channel: 'webhook', status: 'not_configured' }];
}
