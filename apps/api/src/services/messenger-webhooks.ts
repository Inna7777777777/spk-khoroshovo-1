import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { PrismaClient } from '@spk/db';
import { answerAssistant } from './assistant.js';
import { appendAuditLog } from '@spk/audit';
import { handleMaxWebhook } from './max-notifier.js';
import type { PrismaMessengerBindingStore } from './messenger-binding-store.js';
let bindingStore: PrismaMessengerBindingStore | null = null;
export function configureMessengerWebhookStore(store: PrismaMessengerBindingStore) { bindingStore = store; }

type Channel = 'max' | 'whatsapp';
type Headers = Record<string, string | string[] | undefined>;
type WebhookResult = { status: 'PROCESSED' | 'DUPLICATE' | 'NOT_CONFIGURED' | 'INVALID_SIGNATURE' | 'IGNORED' };
const enabled = (channel: Channel) => process.env[channel === 'max' ? 'MAX_BOT_ENABLED' : 'WHATSAPP_BOT_ENABLED'] === 'true';
const first = (v: unknown) => Array.isArray(v) ? v[0] : v;
const header = (h: Headers, key: string) => first(h[key.toLowerCase()] ?? h[key]);
const safeEqual = (a?: string, b?: string) => {
  if (!a || !b) return false;
  const aa = Buffer.from(a), bb = Buffer.from(b);
  return aa.length === bb.length && timingSafeEqual(aa, bb);
};
const object = (v: unknown): Record<string, any> | null => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, any> : null;
const cleanHttps = (raw?: string) => {
  try { const u = new URL(raw ?? ''); return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : ''; } catch { return ''; }
};
const publicSite = () => cleanHttps(process.env.APP_ORIGIN) || 'https://inna7777777777.github.io/spk-khoroshovo-1/';
function verify(channel: Channel, headers: Headers, raw: string | Buffer) {
  if (channel === 'max') return safeEqual(process.env.MAX_BOT_WEBHOOK_SECRET, header(headers, 'x-max-bot-api-secret'));
  const secret = process.env.WHATSAPP_APP_SECRET, signature = header(headers, 'x-hub-signature-256');
  if (!secret || !signature || !String(signature).startsWith('sha256=')) return false;
  const expected = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
  return safeEqual(expected, String(signature));
}
function eventInfo(channel: Channel, body: Record<string, any>) {
  if (channel === 'max') {
    const message = body.message ?? body;
    const id = body.update_id ?? body.event_id ?? message.body?.mid ?? message.mid;
    const text = message.body?.text ?? message.text;
    const sender = message.sender?.user_id ?? body.user?.user_id ?? body.user?.id;
    const chat = message.recipient?.chat_id ?? body.chat_id;
    return { id: id == null ? '' : String(id), text: typeof text === 'string' ? text : '', sender: sender == null ? '' : String(sender), recipient: chat == null ? '' : String(chat) };
  }
  const value = body.entry?.[0]?.changes?.[0]?.value;
  const message = value?.messages?.[0];
  return { id: typeof message?.id === 'string' ? message.id : '', text: typeof message?.text?.body === 'string' ? message.text.body : '', sender: typeof message?.from === 'string' ? message.from : '', recipient: '' };
}
async function claimEvent(db: PrismaClient, channel: Channel, eventId: string) {
  if (!eventId || eventId.length > 512) return false;
  try {
    await db.idempotencyRecord.create({
      data: { actorId: 'messenger-webhook', scope: 'webhook:' + channel, key: eventId, requestHash: 'accepted', status: 'PROCESSING' },
      select: { id: true },
    });
    return true;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return false;
    throw error;
  }
}
function containsSensitiveMessage(value: string) {
  return /\\+?\\d[\\d\\s().-]{8,}\\d/.test(value) ||
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/i.test(value) ||
    /\\b\\d{2}\\s?\\d{2}\\s?\\d{6}\\b/.test(value) ||
    /\\b\\d{2}:\\d{2}:\\d{1,}:\\d{1,}\\b/.test(value) ||
    /\\b[А-ЯЁ][а-яё-]{2,}\\s+[А-ЯЁ][а-яё-]{2,}\\s+[А-ЯЁ][а-яё-]{2,}\\b/.test(value) ||
    /(?:долг|задолженн|начислен)[^\\n]{0,60}\\d/i.test(value);
}
function safeReplyText(value: string) {
  return value.replace(/[\\r\\n\\t]+/g, ' ')
    .replace(/\\+?\\d[\\d\\s().-]{6,}\\d/g, '[скрыто]')
    .replace(/\\b\\d{2}:\\d{2}:\\d{1,}:\\d{1,}\\b/g, '[скрыто]')
    .replace(/\\b[А-ЯЁ][а-яё-]{2,}\\s+[А-ЯЁ][а-яё-]{2,}\\s+[А-ЯЁ][а-яё-]{2,}\\b/g, '[скрыто]')
    .slice(0, 1500);
}
async function sendMax(recipient: string, text: string) {
  const token = process.env.MAX_BOT_TOKEN?.trim();
  if (!token || !recipient) return;
  const url = new URL('https://platform-api.max.ru/messages');
  url.searchParams.set('chat_id', recipient);
  const response = await fetch(url, { method: 'POST', headers: { Authorization: token, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: safeReplyText(text) }), signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('MAX_DELIVERY_FAILED');
}
async function sendWhatsApp(recipient: string, text: string) {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim(), phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!token || !phoneId || !recipient) return;
  const version = (process.env.WHATSAPP_API_VERSION || 'v23.0').trim();
  const url = new URL('https://graph.facebook.com/' + encodeURIComponent(version) + '/' + encodeURIComponent(phoneId) + '/messages');
  const response = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: recipient, type: 'text', text: { body: safeReplyText(text) } }), signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('WHATSAPP_DELIVERY_FAILED');
}
async function publicReply(db: PrismaClient, text: string): Promise<string> {
  const command = text.trim().toLowerCase();
  if (command === '/start' || command === '/help' || command === 'привет') return [
    'Информационный бот СПК «Хорошово-1».',
    'Команды: /schedule — расписание; /details — реквизиты; /contacts — официальные контакты; /cabinet — личный кабинет.',
    'Не отправляйте сюда персональные данные, документы, телефоны, номера участков или сведения о платежах.',
    'Привязка выполняется только одноразовым кодом из личного кабинета.',
    publicSite(),
  ].join('\\n');
  if (command === '/cabinet') return 'Личный кабинет: ' + publicSite();
  if (command === '/schedule') {
    const meetings = await db.meeting.findMany({ where: { startsAt: { gte: new Date() } }, orderBy: { startsAt: 'asc' }, take: 5, select: { title: true, startsAt: true, form: true } });
    return meetings.length ? 'Ближайшие публичные мероприятия:\\n' + meetings.map(x => '• ' + x.title.slice(0, 120) + ' — ' + x.startsAt.toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' }) + (x.form ? ' (' + x.form.slice(0, 80) + ')' : '')).join('\\n') : 'Опубликованное расписание пока отсутствует.';
  }
  if (command === '/details') {
    const row = await db.publicLandingSection.findUnique({ where: { section: 'paymentDetails' }, select: { content: true } });
    const value = object(row?.content);
    const items = Array.isArray(value?.items) ? value!.items.slice(0, 12) : [];
    return items.length ? 'Публичные платёжные реквизиты:\\n' + items.map((x: any) => '• ' + String(x.label ?? '').slice(0, 60) + ': ' + String(x.value ?? '').slice(0, 120)).join('\\n') : 'Реквизиты опубликованы на официальном сайте. Проверьте актуальный документ: ' + publicSite();
  }
  if (command === '/contacts') return 'Официальный контакт СПК: spk.horoshovo-1@yandex.ru. Другие контакты проверяйте на официальном сайте: ' + publicSite();
  if (/^(?:bind|привязать)\\s+/i.test(text.trim())) return 'Код привязки принимается только после запуска бота по одноразовой ссылке, созданной в личном кабинете. Не публикуйте код в группах.';
  if (text.length > 1000) return 'Вопрос слишком длинный. Сформулируйте его короче и не включайте персональные данные.';
  if (containsSensitiveMessage(text)) return 'Не отправляйте боту ФИО, телефоны, паспортные или кадастровые данные и суммы задолженностей. Задайте общий вопрос без персональных сведений.';
  try {
    const answer = await answerAssistant({ provider: 'auto', message: text });
    return safeReplyText(answer.answer);
  } catch (error) {
    if (error instanceof Error && error.message === 'ASSISTANT_PERSONAL_DATA_BLOCKED') return 'Я не принимаю персональные данные. Удалите из вопроса телефоны, ФИО, номера документов, адреса и сведения об участках.';
    return 'Не удалось обработать вопрос. Используйте официальный личный кабинет: ' + publicSite();
  }
}
export function getMessengerBotPublicConfig() {
  return (['max', 'whatsapp'] as const).map(id => {
    const enabledFlag = enabled(id);
    const url = cleanHttps(process.env[id === 'max' ? 'MAX_BOT_PUBLIC_URL' : 'WHATSAPP_PUBLIC_URL']);
    const tokenPresent = id === 'max' ? Boolean(process.env.MAX_BOT_TOKEN?.trim() && process.env.MAX_BOT_WEBHOOK_SECRET?.trim()) : Boolean(process.env.WHATSAPP_ACCESS_TOKEN?.trim() && process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() && process.env.WHATSAPP_VERIFY_TOKEN?.trim() && process.env.WHATSAPP_APP_SECRET?.trim());
    return { id, url: enabledFlag && tokenPresent && url ? url : null, status: enabledFlag && tokenPresent && url ? 'configured' as const : 'not_configured' as const };
  });
}
export function verifyWhatsAppSubscription(mode: string | undefined, token: string | undefined) {
  return enabled('whatsapp') && mode === 'subscribe' && safeEqual(process.env.WHATSAPP_VERIFY_TOKEN, token);
}
export async function handleMessengerWebhook(db: PrismaClient, channel: Channel, headers: Headers, rawBody: string | Buffer): Promise<WebhookResult> {
  if (!enabled(channel)) return { status: 'NOT_CONFIGURED' };
  if (!verify(channel, headers, rawBody)) return { status: 'INVALID_SIGNATURE' };
  let body: Record<string, any> | null;
  try { body = object(JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody)); } catch { body = null; }
  if (!body) return { status: 'IGNORED' };
  if (channel === 'max' && ['bot_started', 'bot_stopped', 'dialog_removed'].includes(String(body.update_type))) {
    const specialEventId = String(body.update_id ?? body.event_id ?? body.message?.body?.mid ?? '');
    if (!specialEventId) return { status: 'IGNORED' };\n    if (!(await claimEvent(db, channel, specialEventId))) return { status: 'DUPLICATE' };
    const result = await handleMaxWebhook(db, process.env.MAX_BOT_WEBHOOK_SECRET, body);
    if (result.status === 'PROCESSED') return { status: 'PROCESSED' };
    return { status: result.status === 'INVALID_WEBHOOK_SECRET' ? 'INVALID_SIGNATURE' : 'IGNORED' };
  }
  const event = eventInfo(channel, body);
  if (!event.id) return { status: 'IGNORED' };
  const claimed = await claimEvent(db, channel, event.id);
  if (!claimed) return { status: 'DUPLICATE' };
  if (!event.text || !event.sender) return { status: 'IGNORED' };
  if (channel === 'whatsapp') {
    const linkMatch = event.text.trim().match(/^LINK\\s+([A-Za-z0-9_-]{32,128})$/i);
    if (linkMatch && bindingStore) {
      const binding = await bindingStore.consumeChallenge('whatsapp', linkMatch[1]!, event.sender);
      if (binding) {
        await appendAuditLog(db, { actorId: binding.userId, action: 'MESSENGER_ACCOUNT_LINKED', entity: 'User', entityId: binding.userId, meta: { channel, consentedAt: binding.consentedAt.toISOString(), initiatedByUser: true } });
        await sendWhatsApp(event.sender, 'Аккаунт привязан. Отвязать его можно в один клик в личном кабинете.');
      } else await sendWhatsApp(event.sender, 'Код привязки недействителен, истёк или уже использован. Создайте новый код в личном кабинете.');
      return { status: 'PROCESSED' };
    }
  }
  const reply = await publicReply(db, event.text);
  if (channel === 'max') await sendMax(event.recipient || event.sender, reply);
  else await sendWhatsApp(event.sender, reply);
  await appendAuditLog(db, { action: 'MESSENGER_INBOUND_PROCESSED', entity: 'MessengerWebhook', entityId: channel + ':' + event.id, meta: { channel, eventId: event.id, command: /^\\//.test(event.text) ? event.text.trim().split(/\\s+/, 1)[0].slice(0, 32) : 'assistant_question' } });
  return { status: 'PROCESSED' };
}
