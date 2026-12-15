import { appendAuditLog } from '@spk/audit';
import { Prisma, type PrismaClient } from '@spk/db';
import { hasPermission } from '@spk/permissions';
import type { AuthenticatedActor } from './authorization.js';

const requiredEnv = (key: string) => {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`BANK_DETAILS_NOT_CONFIGURED:${key}`);
  return value;
};
export function bankDetails() {
  return {
    bankName: requiredEnv('SPK_BANK_NAME'),
    bic: requiredEnv('SPK_BANK_BIC'),
    correspondentAccount: requiredEnv('SPK_BANK_CORR_ACCOUNT'),
    settlementAccount: requiredEnv('SPK_BANK_SETTLEMENT_ACCOUNT'),
  };
}
function amountKopecks(amount: Prisma.Decimal): string {
  if (!amount.isFinite() || amount.lessThanOrEqualTo(0)) throw new Error('INVALID_PAYMENT_AMOUNT');
  return amount.mul(100).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP).toFixed(0);
}
export function buildGostQrString(amount: Prisma.Decimal, purpose: string, payerName = ''): string {
  const bank = bankDetails();
  const fields = [
    'ST00012',
    'Name=СПК Хорошово-1',
    `PersonalAcc=${bank.settlementAccount}`,
    `BankName=${bank.bankName}`,
    `BIC=${bank.bic}`,
    `CorrespAcc=${bank.correspondentAccount}`,
    `Sum=${amountKopecks(amount)}`,
    `Purpose=${purpose.replace(/[|;=\r\n]/g, ' ').slice(0, 180)}`,
  ];
  if (payerName.trim()) fields.push(`PayerName=${payerName.trim().replace(/[|;=\r\n]/g, ' ').slice(0, 100)}`);
  return fields.join('|');
}
export interface AcquiringIntent {
  providerPaymentId: string;
  redirectUrl: string;
  raw?: Record<string, unknown>;
}
export interface AcquiringProvider {
  createIntent(input: { idempotencyKey: string; amount: string; currency: 'RUB'; method: 'CARD'|'SBP'|'SBER_PAY'|'T_PAY'|'MIR_PAY'; description: string }): Promise<AcquiringIntent>;
  verifyWebhook(headers: Record<string, string | string[] | undefined>, rawBody: string): Promise<{ providerPaymentId: string; status: 'SUCCEEDED'|'FAILED'|'REFUNDED'; fiscalReceiptId?: string; fiscalUrl?: string }>;
}
let acquiringProvider: AcquiringProvider | null = null;
export function configureAcquiringProvider(provider: AcquiringProvider) { acquiringProvider = provider; }
export async function createPaymentReceipt(db: PrismaClient, actor: AuthenticatedActor, input: {
  amountRub: string; method: 'GOST_QR_RECEIPT'|'CARD'|'SBP'|'SBER_PAY'|'T_PAY'|'MIR_PAY';
  idempotencyKey: string; purpose: string; provider?: AcquiringProvider;
}, ip?: string) {
  if (!hasPermission(actor.roles, 'payments:create_own')) throw new Error('FORBIDDEN:payments:create_own');
  if (!/^[A-Za-z0-9:_-]{12,128}$/.test(input.idempotencyKey)) throw new Error('INVALID_IDEMPOTENCY_KEY');
  const amount = new Prisma.Decimal(input.amountRub);
  const cents = amountKopecks(amount);
  const existing = await db.payment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) {
    if (!existing.amountRub.equals(amount) || existing.method !== input.method) throw new Error('IDEMPOTENCY_KEY_CONFLICT');
    return { payment: existing, qrString: input.method === 'GOST_QR_RECEIPT' ? buildGostQrString(existing.amountRub, input.purpose) : null, providerUrl: null };
  }
  let providerIntent: AcquiringIntent | undefined;
  if (input.method !== 'GOST_QR_RECEIPT') {
    const provider = input.provider ?? acquiringProvider;
    if (!provider) throw new Error('ACQUIRING_PROVIDER_NOT_CONFIGURED');
    providerIntent = await provider.createIntent({ idempotencyKey: input.idempotencyKey, amount: amount.toFixed(2), currency: 'RUB', method: input.method, description: input.purpose.slice(0, 180) });
  }
  const payment = await db.payment.create({ data: {
    idempotencyKey: input.idempotencyKey, method: input.method, amountRub: amount,
    externalId: providerIntent?.providerPaymentId,
    status: providerIntent ? 'PENDING' : 'AWAITING_MANUAL_REVIEW',
  }});
  await appendAuditLog(db, { actorId: actor.userId, action: 'PAYMENT_RECEIPT_CREATED', entity: 'Payment', entityId: payment.id, meta: { method: input.method, amountRub: amount.toFixed(2), amountKopecks: cents }, ip });
  return {
    payment,
    qrString: input.method === 'GOST_QR_RECEIPT' ? buildGostQrString(amount, input.purpose) : null,
    providerUrl: providerIntent?.redirectUrl ?? null,
    bank: input.method === 'GOST_QR_RECEIPT' ? bankDetails() : null,
    fiscalReceipt: null,
  };
}
export async function applyAcquiringWebhook(db: PrismaClient, provider: AcquiringProvider | null, headers: Record<string, string | string[] | undefined>, rawBody: string, ip?: string) {
  const activeProvider = provider ?? acquiringProvider;
  if (!activeProvider) throw new Error('ACQUIRING_PROVIDER_NOT_CONFIGURED');
  const event = await activeProvider.verifyWebhook(headers, rawBody);
  const payment = await db.payment.findFirst({ where: { externalId: event.providerPaymentId } });
  if (!payment) throw new Error('PAYMENT_NOT_FOUND');
  if (event.status === 'SUCCEEDED' && (!event.fiscalReceiptId || !event.fiscalUrl || !event.fiscalUrl.startsWith('https://'))) throw new Error('FISCAL_RECEIPT_REQUIRED');
  if (payment.status === event.status && payment.fiscalReceiptId === event.fiscalReceiptId && payment.fiscalUrl === event.fiscalUrl) return payment;
  const updated = await db.payment.update({ where: { id: payment.id }, data: {
    status: event.status,
    fiscalReceiptId: event.fiscalReceiptId,
    fiscalUrl: event.fiscalUrl,
  }});
  await appendAuditLog(db, { action: 'PAYMENT_PROVIDER_WEBHOOK', entity: 'Payment', entityId: payment.id, meta: { status: event.status, fiscalReceiptId: event.fiscalReceiptId ?? null, fiscalUrlPresent: Boolean(event.fiscalUrl) }, ip });
  return updated;
}
export async function confirmManualPayment(db: PrismaClient, actor: AuthenticatedActor, paymentId: string, input: { fiscalReceiptId?: string; fiscalUrl?: string }, ip?: string) {
  if (!hasPermission(actor.roles, 'payments:confirm_manual')) throw new Error('FORBIDDEN:payments:confirm_manual');
  const payment = await db.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new Error('PAYMENT_NOT_FOUND');
  if (payment.status !== 'AWAITING_MANUAL_REVIEW') throw new Error('PAYMENT_NOT_AWAITING_MANUAL_REVIEW');
  if (!input.fiscalReceiptId || !input.fiscalUrl || !input.fiscalUrl.startsWith('https://')) throw new Error('FISCAL_RECEIPT_LINK_REQUIRED');
  const updated = await db.payment.update({ where: { id: paymentId }, data: { status: 'SUCCEEDED', confirmedById: actor.userId, fiscalReceiptId: input.fiscalReceiptId, fiscalUrl: input.fiscalUrl } });
  await appendAuditLog(db, { actorId: actor.userId, action: 'PAYMENT_CONFIRMED', entity: 'Payment', entityId: paymentId, meta: { fiscalReceiptId: input.fiscalReceiptId ?? null, fiscalUrlPresent: Boolean(input.fiscalUrl) }, ip });
  return { ...updated, receiptUrl: updated.fiscalUrl };
}
