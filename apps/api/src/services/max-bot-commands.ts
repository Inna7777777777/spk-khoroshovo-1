const DEFAULT_SITE_URL = 'https://inna7777777777.github.io/spk-khoroshovo-1/';
export const MAX_GROUP_INVITE = 'https://max.ru/join/TTXGYjUGWffAhztvTLvZDS5q58d5h_voaVrC8Wssukw';
const WHATSAPP_URL = 'https://chat.whatsapp.com/1zFsyb2wnzHBUMQd05ImyW?s=cl&p=a&iam=2';
const VK_URL = 'https://vk.com/club228905465';
const TELEGRAM_URL = 'https://t.me/SPK_Khoroshovo_1';

type InfrastructureEntry = { title?: unknown; status?: unknown; stateLabel?: unknown; detail?: unknown };
function safeText(value: unknown, max = 280): string {
  return typeof value === 'string' ? value.replace(/[<>]/g, '').trim().slice(0, max) : '';
}
function infrastructureLines(content: unknown): string[] {
  const items = content && typeof content === 'object' && !Array.isArray(content) ? (content as { items?: unknown }).items : undefined;
  if (!Array.isArray(items) || items.length === 0) return [
    '• Электросети и освещение — сведения пока не опубликованы.',
    '• Вывоз отходов — сведения пока не опубликованы.',
    '• Въезды и внутренние проезды — сведения пока не опубликованы.',
  ];
  const lines = (items as InfrastructureEntry[]).slice(0, 20).flatMap((item) => {
    const title = safeText(item?.title, 100);
    const label = safeText(item?.stateLabel, 160);
    const detail = safeText(item?.detail, 280);
    if (!title) return [];
    const fallback: Record<string, string> = { ok: 'В рабочем состоянии', seasonal: 'Сезонный режим', warning: 'Есть замечания', pending: 'Ожидает уточнения' };
    const status = label || fallback[String(item?.status)] || 'Статус уточняется';
    return ['• ' + title + ': ' + status + (detail ? ' — ' + detail : '')];
  });
  return lines.length ? lines : ['• Данные об инфраструктуре пока не опубликованы.'];
}

export function buildMaxCommandReply(command: string, options: { infrastructure?: unknown; siteUrl?: string } = {}): string | null {
  const normalized = command.trim().split(/\s+/, 1)[0]?.toLowerCase().replace(/@[\w.]+$/, '');
  const siteUrl = safeText(options.siteUrl, 300) || DEFAULT_SITE_URL;
  if (normalized === '/start' || normalized === '/help') return [
    'Здравствуйте! Это информационный бот СПК «ХОРОШОВО-1».',
    '',
    'Открытый сайт: ' + siteUrl,
    'Группа жителей в MAX: ' + MAX_GROUP_INVITE,
    '',
    'Команды: /status — инфраструктура; /budget — план ФЭО; /links — каналы кооператива.',
    'Для привязки предусмотрен POST /api/max/link-challenge. В текущем репозитории ещё не подключён постоянный MaxConversationLinkStore: до его настройки endpoint вернёт MAX_BINDING_STORE_NOT_CONFIGURED. Не отправляйте секреты или коды привязки в общий чат.',
  ].join('\n');
  if (normalized === '/status') return ['Актуальные публичные статусы инфраструктуры СПК «ХОРОШОВО-1»:', ...infrastructureLines(options.infrastructure)].join('\n');
  if (normalized === '/budget') return [
    'Плановые итоги смет СПК «ХОРОШОВО-1»:',
    '• Членская смета: 3 277 839,76 ₽.',
    '• Целевая смета: 1 370 370,20 ₽.',
    '',
    'Это плановые суммы по ФЭО, а не подтверждённые фактические расходы.',
  ].join('\n');
  if (normalized === '/links') return [
    'Официальные каналы СПК «ХОРОШОВО-1»:',
    '• MAX: ' + MAX_GROUP_INVITE,
    '• WhatsApp: ' + WHATSAPP_URL,
    '• VK: ' + VK_URL,
    '• Telegram: ' + TELEGRAM_URL,
  ].join('\n');
  return null;
}