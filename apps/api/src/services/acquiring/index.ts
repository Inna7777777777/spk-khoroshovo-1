import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import type { AcquiringProvider } from '../receipts.js';

type ProviderName = 'mock' | 'yookassa' | 'tkassa' | 'cloudpayments' | 'rshb';
type PaymentMethod = 'CARD' | 'SBP' | 'SBER_PAY' | 'T_PAY' | 'MIR_PAY';
type IntentInput = Parameters<AcquiringProvider['createIntent']>[0] & { plotNumber?: string };
type Event = Awaited<ReturnType<AcquiringProvider['verifyWebhook']>>;

const env = (name: string) => process.env[name]?.trim() ?? '';
const required = (...names: string[]) => names.every((name) => Boolean(env(name)));
const json = (raw: string): Record<string, any> => {
  const value = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_WEBHOOK');
  return value;
};
const equalHex = (actual: string, expected: string) => {
  const a = Buffer.from(actual.toLowerCase(), 'hex'), b = Buffer.from(expected.toLowerCase(), 'hex');
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
};
const hmac = (secret: string, value: string) => createHmac('sha256', secret).update(value).digest('hex');
const amount = (value: unknown) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new Error('INVALID_PAYMENT_AMOUNT');
  return n.toFixed(2);
};
const resultEvent = (id: string, status: string, value: any, eventId?: string): Event => {
  const normalized = String(status).toUpperCase();
  if (!id || !['SUCCEEDED', 'CONFIRMED', 'AUTHORIZED', 'COMPLETED', 'PAID', 'FAILED', 'CANCELED', 'CANCELLED', 'REFUNDED'].includes(normalized)) throw new Error('INVALID_PROVIDER_STATUS');
  return {
    providerPaymentId: id,
    status: ['SUCCEEDED', 'CONFIRMED', 'AUTHORIZED', 'COMPLETED', 'PAID'].includes(normalized) ? 'SUCCEEDED' : normalized === 'REFUNDED' ? 'REFUNDED' : 'FAILED',
    eventId: eventId ?? id,
    amountRub: amount(value.amountRub ?? value.amount ?? value.Amount),
    currency: String(value.currency ?? value.Currency ?? 'RUB').toUpperCase(),
    plotNumber: String(value.plotNumber ?? value.plot ?? value.OrderId ?? ''),
    fiscalReceiptId: value.fiscalReceiptId,
    fiscalUrl: value.fiscalUrl,
  } as Event;
};
async function request(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`ACQUIRING_GATEWAY_ERROR:${response.status}`);
  return data as Record<string, any>;
}
function validateCredentials(provider: ProviderName): boolean {
  switch (provider) {
    case 'mock': return Boolean(env('ACQUIRING_MOCK_WEBHOOK_SECRET'));
    case 'yookassa': return required('YOOKASSA_SHOP_ID', 'YOOKASSA_SECRET_KEY', 'YOOKASSA_RETURN_URL');
    case 'tkassa': return required('TKASSA_TERMINAL_KEY', 'TKASSA_PASSWORD', 'TKASSA_SUCCESS_URL', 'TKASSA_FAIL_URL');
    case 'cloudpayments': return required('CLOUDPAYMENTS_PUBLIC_ID', 'CLOUDPAYMENTS_API_SECRET');
    case 'rshb': return required('RSHB_ACQUIRING_BASE_URL', 'RSHB_ACQUIRING_USERNAME', 'RSHB_ACQUIRING_PASSWORD', 'RSHB_ACQUIRING_RETURN_URL', 'RSHB_ACQUIRING_WEBHOOK_SECRET') || required('RSHB_ACQUIRING_BASE_URL', 'RSHB_ACQUIRING_TOKEN', 'RSHB_ACQUIRING_RETURN_URL', 'RSHB_ACQUIRING_WEBHOOK_SECRET');
  }
}
function authHeader(user: string, pass: string) { return 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64'); }

function createMock(): AcquiringProvider {
  const secret = env('ACQUIRING_MOCK_WEBHOOK_SECRET');
  return {
    async createIntent(input: IntentInput) {
      const id = input.idempotencyKey;
      const token = hmac(secret, id);
      const base = env('APP_ORIGIN') || 'http://localhost:4000';
      const url = new URL('/api/payments/mock/checkout', base);
      url.searchParams.set('id', id); url.searchParams.set('sig', token);
      url.searchParams.set('amount', input.amount); url.searchParams.set('method', input.method); url.searchParams.set('plotNumber', input.plotNumber ?? '');
      return { providerPaymentId: id, redirectUrl: url.toString() };
    },
    async verifyWebhook(headers, rawBody) {
      const supplied = String(headers['x-mock-signature'] ?? headers['X-Mock-Signature'] ?? '');
      if (!equalHex(supplied, hmac(secret, rawBody))) throw new Error('WEBHOOK_SIGNATURE_INVALID');
      const data = json(rawBody);
      return resultEvent(String(data.id), String(data.status), data, String(data.eventId ?? data.id));
    },
  };
}
function createYooKassa(): AcquiringProvider {
  const shop = env('YOOKASSA_SHOP_ID'), key = env('YOOKASSA_SECRET_KEY');
  return {
    async createIntent(input: IntentInput) {
      const data = await request('https://api.yookassa.ru/v3/payments', {
        method: 'POST', headers: { Authorization: authHeader(shop, key), 'Content-Type': 'application/json', 'Idempotence-Key': input.idempotencyKey },
        body: JSON.stringify({ amount: { value: amount(input.amount), currency: 'RUB' }, capture: true, confirmation: { type: 'redirect', return_url: env('YOOKASSA_RETURN_URL') }, description: input.description, metadata: { plotNumber: input.plotNumber ?? '', method: input.method } }),
      });
      if (!data.id || !data.confirmation?.confirmation_url) throw new Error('YOOKASSA_INVALID_RESPONSE');
      return { providerPaymentId: String(data.id), redirectUrl: String(data.confirmation.confirmation_url) };
    },
    async verifyWebhook(_headers, rawBody) {
      const hook = json(rawBody), id = String(hook.object?.id ?? '');
      if (!id) throw new Error('YOOKASSA_PAYMENT_ID_REQUIRED');
      const actual = await request(`https://api.yookassa.ru/v3/payments/${encodeURIComponent(id)}`, { headers: { Authorization: authHeader(shop, key) } });
      if (String(actual.id) !== id) throw new Error('PROVIDER_PAYMENT_ID_MISMATCH');
      return resultEvent(id, String(actual.status), { amount: actual.amount?.value, currency: actual.amount?.currency, plotNumber: actual.metadata?.plotNumber, fiscalReceiptId: actual.metadata?.fiscalReceiptId, fiscalUrl: actual.metadata?.fiscalUrl }, String(hook.event ?? id));
    },
  };
}
function createTkassa(): AcquiringProvider {
  const terminal = env('TKASSA_TERMINAL_KEY'), password = env('TKASSA_PASSWORD');
  const sign = (fields: Record<string, any>) => {
    const canonical = Object.keys(fields).filter((k) => k !== 'Token' && fields[k] !== undefined && fields[k] !== null && typeof fields[k] !== 'object').sort().map((k) => `${k}=${fields[k]}`).join('&') + `&Password=${password}`;
    return createHash('sha256').update(canonical).digest('hex');
  };
  return {
    async createIntent(input: IntentInput) {
      const fields: Record<string, any> = { TerminalKey: terminal, Amount: String(Math.round(Number(input.amount) * 100)), OrderId: input.idempotencyKey, Description: input.description, SuccessURL: env('TKASSA_SUCCESS_URL'), FailURL: env('TKASSA_FAIL_URL'), DATA: { plotNumber: input.plotNumber ?? '', currency: 'RUB', method: input.method } };
      const data = await request('https://securepay.tinkoff.ru/v2/Init', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...fields, Token: sign(fields) }) });
      if (!data.Success || !data.PaymentURL || !data.PaymentId) throw new Error('TKASSA_INIT_FAILED');
      return { providerPaymentId: String(data.PaymentId), redirectUrl: String(data.PaymentURL) };
    },
    async verifyWebhook(_headers, rawBody) {
      const hook = json(rawBody);
      if (!hook.Token || !equalHex(String(hook.Token), sign(hook))) throw new Error('WEBHOOK_SIGNATURE_INVALID');
      const id = String(hook.PaymentId ?? '');
      if (!id) throw new Error('TKASSA_PAYMENT_ID_REQUIRED');
      const status = await request('https://securepay.tinkoff.ru/v2/GetState', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ TerminalKey: terminal, PaymentId: id, Token: sign({ TerminalKey: terminal, PaymentId: id }) }) });
      if (String(status.PaymentId) !== id) throw new Error('PROVIDER_PAYMENT_ID_MISMATCH');
      return resultEvent(id, String(status.Status), { amount: Number(status.Amount) / 100, currency: 'RUB', plotNumber: hook.DATA?.plotNumber ?? hook.OrderId }, String(hook.NotificationId ?? id));
    },
  };
}
function createCloudPayments(): AcquiringProvider {
  const publicId = env('CLOUDPAYMENTS_PUBLIC_ID'), secret = env('CLOUDPAYMENTS_API_SECRET');
  return {
    async createIntent(input: IntentInput) {
      const data = await request('https://api.cloudpayments.ru/payments/cards/charge', { method: 'POST', headers: { Authorization: authHeader(publicId, secret), 'Content-Type': 'application/json', 'X-Request-ID': input.idempotencyKey }, body: JSON.stringify({ Amount: Number(input.amount), Currency: 'RUB', Description: input.description, AccountId: input.plotNumber ?? input.idempotencyKey, JsonData: { idempotencyKey: input.idempotencyKey, plotNumber: input.plotNumber ?? '', method: input.method } }) });
      if (!data.Success || !data.Model?.TransactionId || !data.Model?.AcsUrl) throw new Error('CLOUDPAYMENTS_INIT_FAILED');
      return { providerPaymentId: String(data.Model.TransactionId), redirectUrl: String(data.Model.AcsUrl) };
    },
    async verifyWebhook(headers, rawBody) {
      const supplied = String(headers['content-hmac'] ?? headers['Content-HMAC'] ?? headers['x-content-hmac'] ?? headers['X-Content-HMAC'] ?? '');
      const expected = createHmac('sha256', secret).update(Buffer.from(rawBody, 'utf8')).digest('base64');
      if (supplied !== expected) throw new Error('WEBHOOK_SIGNATURE_INVALID');
      const hook = json(rawBody);
      const id = String(hook.TransactionId ?? hook.TransactionID ?? '');
      if (!id) throw new Error('CLOUDPAYMENTS_TRANSACTION_ID_REQUIRED');
      const status = await request('https://api.cloudpayments.ru/payments/get', { method: 'POST', headers: { Authorization: authHeader(publicId, secret), 'Content-Type': 'application/json' }, body: JSON.stringify({ TransactionId: Number(id) }) });
      const model = status.Model ?? {};
      return resultEvent(id, String(model.Status ?? hook.Status), { amount: model.Amount ?? hook.Amount, currency: model.Currency ?? hook.Currency, plotNumber: hook.AccountId ?? hook.JsonData?.plotNumber }, String(hook.TransactionId));
    },
  };
}
function createRshb(): AcquiringProvider {
  const base = env('RSHB_ACQUIRING_BASE_URL').replace(/\/+$/, '');
  const requireFiscalReceipt = env('RSHB_ACQUIRING_REQUIRE_FISCAL_RECEIPT').toLowerCase() === 'true';
  const auth = () => {
    const params = new URLSearchParams();
    if (env('RSHB_ACQUIRING_TOKEN')) params.set('token', env('RSHB_ACQUIRING_TOKEN'));
    else { params.set('userName', env('RSHB_ACQUIRING_USERNAME')); params.set('password', env('RSHB_ACQUIRING_PASSWORD')); }
    return params;
  };
  const endpoint = (pathName: string, fallback: string) => {
    const path = env(pathName) || fallback;
    if (path.startsWith('https://')) return path;
    if (path.startsWith('/')) return new URL(path, base).toString();
    return base + '/' + path.replace(/^\/+/, '');
  };
  const postForm = async (url: string, values: URLSearchParams) => {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: values.toString() });
    const data = await response.json().catch(() => ({})) as Record<string, any>;
    if (!response.ok || (data.errorCode && String(data.errorCode) !== '0') || data.error === true) throw new Error('RSHB_GATEWAY_ERROR:' + String(data.errorMessage ?? data.errorCode ?? response.status));
    return data;
  };
  const statusByOrder = async (orderId: string, orderNumber?: string) => {
    const params = auth();
    if (orderId) params.set('orderId', orderId); else if (orderNumber) params.set('orderNumber', orderNumber);
    params.set('language', 'ru');
    return postForm(endpoint('RSHB_ACQUIRING_STATUS_PATH', 'getOrderStatusExtended.do'), params);
  };
  const merchantParams = (state: Record<string, any>) => {
    const list = Array.isArray(state.merchantOrderParams) ? state.merchantOrderParams : [];
    const found = list.find((item: any) => item?.name === 'plotNumber')?.value;
    if (found) return String(found);
    return String(state.orderDescription ?? '').match(/участок\s*№\s*([^\s)]+)/i)?.[1] ?? '';
  };
  const receiptByOrder = async (orderId: string) => {
    const params = auth();
    params.set('orderId', orderId);
    params.set('language', 'ru');
    return postForm(endpoint('RSHB_ACQUIRING_RECEIPT_STATUS_PATH', 'getReceiptStatus.do'), params);
  };
  return {
    async createIntent(input: IntentInput) {
      const params = auth();
      params.set('orderNumber', input.idempotencyKey);
      params.set('amount', String(Math.round(Number(amount(input.amount)) * 100)));
      params.set('currency', '643');
      params.set('returnUrl', env('RSHB_ACQUIRING_RETURN_URL'));
      if (env('RSHB_ACQUIRING_FAIL_URL')) params.set('failUrl', env('RSHB_ACQUIRING_FAIL_URL'));
      if (env('RSHB_ACQUIRING_CALLBACK_URL')) params.set('dynamicCallbackUrl', env('RSHB_ACQUIRING_CALLBACK_URL'));
      params.set('description', input.description + ' | Заказ СПК ' + input.idempotencyKey);
      params.set('language', 'ru');
      params.set('jsonParams', JSON.stringify({ plotNumber: input.plotNumber ?? '', method: input.method, idempotencyKey: input.idempotencyKey }));
      const data = await postForm(endpoint('RSHB_ACQUIRING_REGISTER_PATH', 'register.do'), params);
      if (!data.orderId || !data.formUrl) throw new Error('RSHB_INVALID_GATEWAY_RESPONSE');
      return { providerPaymentId: String(data.orderId), redirectUrl: String(data.formUrl) };
    },
    async verifyWebhook(_headers, rawBody) {
      let hook: Record<string, any>;
      try { hook = json(rawBody); } catch { hook = Object.fromEntries(new URLSearchParams(rawBody).entries()); }
      const checksum = String(hook.checksum ?? hook.Checksum ?? '');
      const signed = Object.entries(hook).filter(([key]) => !['checksum','Checksum','sign_alias','signAlias'].includes(key)).sort(([a],[b]) => a.localeCompare(b)).map(([key,value]) => key + ';' + String(value) + ';').join('');
      if (!checksum || !equalHex(checksum, hmac(env('RSHB_ACQUIRING_WEBHOOK_SECRET'), signed))) throw new Error('WEBHOOK_SIGNATURE_INVALID');
      const id = String(hook.mdOrder ?? hook.orderId ?? hook.OrderId ?? '');
      const orderNumber = String(hook.orderNumber ?? hook.OrderNumber ?? '');
      if (!id) throw new Error('RSHB_ORDER_ID_REQUIRED');
      const state = await statusByOrder(id, orderNumber);
      if (String(state.errorCode ?? '0') !== '0' || ![0,1,2,3,4,5,6,7,8].includes(Number(state.orderStatus))) throw new Error('RSHB_ORDER_STATUS_UNAVAILABLE');
      if (orderNumber && String(state.orderNumber ?? '') !== orderNumber) throw new Error('PROVIDER_ORDER_NUMBER_MISMATCH');
      if (Number(state.amount) < 1 || !state.currency) throw new Error('RSHB_STATUS_AMOUNT_MISSING');
      const plotNumber = merchantParams(state);
      if (!plotNumber) throw new Error('RSHB_PLOT_NUMBER_MISSING');
      const bankStatus = Number(state.orderStatus), operation = String(hook.operation ?? '').toLowerCase(), callbackStatus = String(hook.status ?? '');
      if (!['approved','deposited','reversed','refunded','declinedbytimeout','declinedcardpresent'].includes(operation) || !['0','1'].includes(callbackStatus)) throw new Error('RSHB_CALLBACK_EVENT_INVALID');
      if ([1,5,7,8].includes(bankStatus)) throw new Error('RSHB_PAYMENT_NOT_FINAL');
      const status = bankStatus === 2 ? 'SUCCEEDED' : bankStatus === 4 ? 'REFUNDED' : 'FAILED';
      if (status === 'SUCCEEDED' && callbackStatus !== '1') throw new Error('RSHB_CALLBACK_STATUS_MISMATCH');
      let fiscalReceiptId: string | undefined, fiscalUrl: string | undefined;
      if (status === 'SUCCEEDED' && requireFiscalReceipt) {
        const receipts = await receiptByOrder(id);
        const receipt = (Array.isArray(receipts.receipt) ? receipts.receipt : []).find((item: any) => Number(item.receiptStatus) === 1 && item.uuid && item.ofd_receipt_url);
        if (!receipt) throw new Error('RSHB_FISCAL_RECEIPT_PENDING');
        fiscalReceiptId = String(receipt.uuid);
        fiscalUrl = String(receipt.ofd_receipt_url);
      }
      return resultEvent(id, status, { amount: Number(state.amount) / 100, currency: String(state.currency) === '643' ? 'RUB' : String(state.currency), plotNumber, fiscalReceiptId, fiscalUrl }, id + ':' + operation + ':' + callbackStatus);
    },
  };
}
export function isMockAcquiringEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' && env('ACQUIRING_PROVIDER').toLowerCase() === 'mock' && validateCredentials('mock');
}

export function createAcquiringProvider(provider: string | undefined = env('ACQUIRING_PROVIDER')): AcquiringProvider | null {
  const name = provider?.toLowerCase() as ProviderName | undefined;
  if (!name || !['mock', 'yookassa', 'tkassa', 'cloudpayments', 'rshb'].includes(name) || !validateCredentials(name)) return null;
  if (name === 'mock' && process.env.NODE_ENV === 'production') return null;
  switch (name) {
    case 'mock': return createMock();
    case 'yookassa': return createYooKassa();
    case 'tkassa': return createTkassa();
    case 'cloudpayments': return createCloudPayments();
    case 'rshb': return createRshb();
  }
}
