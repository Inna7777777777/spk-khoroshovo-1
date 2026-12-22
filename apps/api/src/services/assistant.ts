import { randomUUID } from 'node:crypto';

export type AssistantProvider = 'auto' | 'gigachat' | 'deepseek';
type ChatMessage = { role: 'user' | 'assistant'; content: string };

const SYSTEM_PROMPT = [
  'Ты — СПК-Ассистент, русскоязычный справочный помощник по использованию портала и общим вопросам кооператива.',
  'Отвечай только на основании вопроса пользователя и явно предоставленных публичных сведений.',
  'Не утверждай, что видел закрытые документы, личный кабинет, реестр или платежи.',
  'Не запрашивай и не обрабатывай паспортные данные, телефоны, адреса, email, пароли, номера участков и иные персональные данные.',
  'Не принимай юридически значимые решения и не меняй данные, роли, платежи, реестр или документы.',
  'Если не хватает официальных сведений, прямо скажи об этом и предложи направить обращение через портал.',
  'Не выдумывай нормы права, тарифы, суммы, даты и решения.',
].join(' ');

function containsPersonalData(value: string): boolean {
  return /(?:\b\+?\d[\d\s().-]{8,}\d\b)|(?:[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})|(?:\b\d{2}\s?\d{2}\s?\d{6}\b)/i.test(value);
}

async function deepSeek(messages: ChatMessage[]): Promise<string> {
  const key = process.env.DEEPSEEK_API_KEY?.trim();
  if (!key) throw new Error('DEEPSEEK_NOT_CONFIGURED');
  const response = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: process.env.DEEPSEEK_MODEL || 'deepseek-flash', messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages], temperature: 0.3, max_tokens: 1200 }),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(response.status === 429 ? 'ASSISTANT_RATE_LIMITED' : 'DEEPSEEK_UPSTREAM_ERROR');
  const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const answer = data.choices?.[0]?.message?.content?.trim();
  if (!answer) throw new Error('ASSISTANT_EMPTY_RESPONSE');
  return answer;
}

let gigaToken: { value: string; expiresAt: number } | null = null;
async function getGigaToken(): Promise<string> {
  if (gigaToken && gigaToken.expiresAt > Date.now() + 60000) return gigaToken.value;
  const key = process.env.GIGACHAT_AUTH_KEY?.trim();
  if (!key) throw new Error('GIGACHAT_NOT_CONFIGURED');
  const scope = process.env.GIGACHAT_SCOPE || 'GIGACHAT_API_B2B';
  if (!['GIGACHAT_API_B2B', 'GIGACHAT_API_CORP'].includes(scope)) throw new Error('GIGACHAT_BUSINESS_SCOPE_REQUIRED');
  const response = await fetch('https://ngw.devices.sberbank.ru:9443/api/v2/oauth', {
    method: 'POST',
    headers: { Authorization: `Basic ${key}`, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', RqUID: randomUUID() },
    body: new URLSearchParams({ scope }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('GIGACHAT_AUTH_FAILED');
  const data = await response.json() as { access_token?: string; expires_at?: number };
  if (!data.access_token) throw new Error('GIGACHAT_AUTH_FAILED');
  gigaToken = { value: data.access_token, expiresAt: Number(data.expires_at ?? Date.now() + 1500000) };
  return gigaToken.value;
}

async function gigaChat(messages: ChatMessage[]): Promise<string> {
  const token = await getGigaToken();
  const response = await fetch('https://api.giga.chat/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: process.env.GIGACHAT_MODEL || 'GigaChat-2-Pro', messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages], temperature: 0.3, max_tokens: 1200 }),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(response.status === 429 ? 'ASSISTANT_RATE_LIMITED' : 'GIGACHAT_UPSTREAM_ERROR');
  const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const answer = data.choices?.[0]?.message?.content?.trim();
  if (!answer) throw new Error('ASSISTANT_EMPTY_RESPONSE');
  return answer;
}

export function assistantProviderStatus() {
  return {
    gigachat: Boolean(process.env.GIGACHAT_AUTH_KEY) && ['GIGACHAT_API_B2B', 'GIGACHAT_API_CORP'].includes(process.env.GIGACHAT_SCOPE || 'GIGACHAT_API_B2B'),
    deepseek: Boolean(process.env.DEEPSEEK_API_KEY),
    defaultProvider: process.env.ASSISTANT_DEFAULT_PROVIDER || 'auto',
  };
}

export async function answerAssistant(input: { provider?: AssistantProvider; message?: string }) {
  const message = typeof input.message === 'string' ? input.message.trim() : '';
  if (!message || message.length > 4000) throw new Error('ASSISTANT_MESSAGE_INVALID');
  if (containsPersonalData(message)) throw new Error('ASSISTANT_PERSONAL_DATA_BLOCKED');
  const provider = input.provider || 'auto';
  if (!['auto', 'gigachat', 'deepseek'].includes(provider)) throw new Error('ASSISTANT_PROVIDER_INVALID');
  const messages: ChatMessage[] = [{ role: 'user', content: message }];
  const status = assistantProviderStatus();
  if (provider === 'gigachat') return { provider: 'gigachat', answer: await gigaChat(messages) };
  if (provider === 'deepseek') return { provider: 'deepseek', answer: await deepSeek(messages) };
  const preferred = process.env.ASSISTANT_DEFAULT_PROVIDER === 'deepseek' ? 'deepseek' : 'gigachat';
  const order = preferred === 'deepseek' ? [deepSeek, gigaChat] : [gigaChat, deepSeek];
  const available = preferred === 'deepseek' ? [status.deepseek, status.gigachat] : [status.gigachat, status.deepseek];
  let lastError: unknown;
  for (let i = 0; i < order.length; i++) {
    if (!available[i]) continue;
    try { return { provider: i === 0 ? preferred : preferred === 'deepseek' ? 'gigachat' : 'deepseek', answer: await order[i](messages) }; }
    catch (error) { lastError = error; }
  }
  if (lastError instanceof Error) throw lastError;
  throw new Error('ASSISTANT_NOT_CONFIGURED');
}
