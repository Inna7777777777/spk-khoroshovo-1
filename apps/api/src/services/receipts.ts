import { createHash } from 'node:crypto';
import { appendAuditLog } from '@spk/audit';
import { SPK_REQUISITES } from '@spk/config';
import { Prisma, type PrismaClient } from '@spk/db';
import { hasPermission } from '@spk/permissions';
import type { AuthenticatedActor } from './authorization.js';

const requiredEnv = (key: string) => {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`BANK_DETAILS_NOT_CONFIGURED:${key}`);
  return value;
};
export function bankDetails() {
  const bankName = requiredEnv('SPK_BANK_NAME');
  const bic = requiredEnv('SPK_BANK_BIC');
  const correspondentAccount = requiredEnv('SPK_BANK_CORR_ACCOUNT');
  const settlementAccount = requiredEnv('SPK_BANK_SETTLEMENT_ACCOUNT');
  if (!/^[0-9]{9}$/.test(bic) || !/^[0-9]{20}$/.test(correspondentAccount) || !/^[0-9]{20}$/.test(settlementAccount)) throw new Error('BANK_DETAILS_INVALID');
  return {
    bankName,
    bic,
    correspondentAccount,
    settlementAccount,
    payeeName: SPK_REQUISITES.fullName,
    inn: SPK_REQUISITES.inn,
    kpp: SPK_REQUISITES.kpp,
    ogrn: SPK_REQUISITES.ogrn,
  };
}
function amountKopecks(amount: Prisma.Decimal): string {
  if (!amount.isFinite() || amount.lessThanOrEqualTo(0) || amount.decimalPlaces() > 2) throw new Error('INVALID_PAYMENT_AMOUNT');
  return amount.mul(100).toDecimalPlaces(0).toFixed(0);
}
const cleanQrValue = (value: string, max = 180) => value.replace(/[|;=\r\n]/g, ' ').trim().slice(0, max);
export function buildGostQrString(amount: Prisma.Decimal, purposeKind: ReceiptPurpose, plotNumber: string, payerName = ''): string {
  const bank = bankDetails();
  if (!plotNumber?.trim()) throw new Error('PLOT_NUMBER_REQUIRED');
  if (!Object.prototype.hasOwnProperty.call(purposeLabel, purposeKind)) throw new Error('INVALID_RECEIPT_PURPOSE');
  const purpose = `${purposeLabel[purposeKind]}${purposeKind === 'ELECTRICITY' ? ' (только для участков без прямого договора с Мосэнерго)' : ''} (участок №${plotNumber.trim()})`;
  const fields = [
    'ST00012',
    `Name=${cleanQrValue(bank.payeeName, 100)}`,
    `PersonalAcc=${bank.settlementAccount}`,
    `BankName=${cleanQrValue(bank.bankName, 100)}`,
    `BIC=${bank.bic}`,
    `CorrespAcc=${bank.correspondentAccount}`,
    `PayeeINN=${bank.inn}`,
    `KPP=${bank.kpp}`,
    `Sum=${amountKopecks(amount)}`,
    `Purpose=${cleanQrValue(purpose)}`,
  ];
  if (payerName.trim()) fields.push(`PayerName=${cleanQrValue(payerName, 100)}`);
  return fields.join('|');
}

export type ReceiptPurpose = 'MEMBERSHIP_FEE' | 'TARGET_FEE' | 'ELECTRICITY';
const purposeLabel: Record<ReceiptPurpose, string> = {
  MEMBERSHIP_FEE: 'Членские взносы',
  TARGET_FEE: 'Целевой взнос',
  ELECTRICITY: 'Электричество',
};
export interface AcquiringIntent {
  providerPaymentId: string;
  redirectUrl: string;
}
export interface AcquiringProvider {
  createIntent(input: { idempotencyKey: string; amount: string; currency: 'RUB'; method: 'CARD'|'SBP'|'SBER_PAY'|'T_PAY'|'MIR_PAY'; description: string; plotNumber: string }): Promise<AcquiringIntent>;
  verifyWebhook(headers: Record<string, string | string[] | undefined>, rawBody: string): Promise<{ providerPaymentId: string; status: 'SUCCEEDED'|'FAILED'|'REFUNDED'; amountRub: string; currency: string; plotNumber: string; fiscalReceiptId?: string; fiscalUrl?: string; eventId?: string }>;
}
let acquiringProvider: AcquiringProvider | null = null;
export function configureAcquiringProvider(provider: AcquiringProvider | null) { acquiringProvider = provider; }

export function paymentCapabilities() {
  let qrAvailable = false;
  try { bankDetails(); qrAvailable = true; } catch { /* Missing bank details disables QR without exposing configuration. */ }
  return { qrAvailable, acquiringAvailable: acquiringProvider !== null };
}

export async function hasDirectMosenergoContract(db: PrismaClient, plotId: string) {
  const plot = await db.plot.findUnique({ where: { id: plotId }, include: { meters: true } });
  if (!plot) throw new Error('PLOT_NOT_FOUND');
  const meterMarker = /^(?:DIRECT[_ -]?(?:MOSENERGO(?:SBYT)?|MOSENERGOSBYT)|MOSENERGO(?:SBYT)?|МОСЭНЕРГОСБЫТ|МОСЭНЕРГО)/i;
  if (plot.meters.some((meter) => meterMarker.test(meter.serialNo.trim()))) return true;
  const contractMarker = /(DIRECT[_ -]?(?:MOSENERGO(?:SBYT)?|MOSENERGOSBYT)|(?:MOSENERGO|MOSENERGOSBYT)[_ -]?DIRECT|МОСЭНЕРГОСБЫТ|МОСЭНЕРГО[_ -]?ПРЯМОЙ|ПРЯМОЙ[_ -]?ДОГОВОР)/i;
  const docs = await db.document.findMany({ where: { category: 'CONTRACT' }, select: { title: true, searchText: true } });
  const plotTokens = [plot.plotNumber, plot.cadastralNumber].filter((value): value is string => Boolean(value));
  return docs.some((doc) => {
    const text = `${doc.title} ${doc.searchText}`;
    const utilityContract = /(?:мосэнергосбыт|мосэнерго|mosenergosbyt|mosenergo)/i.test(text) && /(?:договор|contract|прям|индивидуал|лицевой\s+сч[её]т)/i.test(text);
    const explicitlyDirect = contractMarker.test(text) || utilityContract;
    return explicitlyDirect && plotTokens.some((token) => text.includes(token));
  });
}
export async function createPaymentReceipt(db: PrismaClient, actor: AuthenticatedActor, input: {
  amountRub: string; method: 'GOST_QR_RECEIPT'|'CARD'|'SBP'|'SBER_PAY'|'T_PAY'|'MIR_PAY';
  idempotencyKey: string; plotNumber: string; chargeId: string; purposeKind: ReceiptPurpose; payerName?: string;
}, ip?: string) {
  if (!hasPermission(actor.roles, 'payments:create_own')) throw new Error('FORBIDDEN:payments:create_own');
  if (!/^[A-Za-z0-9:_-]{12,128}$/.test(input.idempotencyKey)) throw new Error('INVALID_IDEMPOTENCY_KEY');
  if (!input.plotNumber?.trim()) throw new Error('PLOT_NUMBER_REQUIRED');
  if (!input.chargeId?.trim()) throw new Error('CHARGE_ID_REQUIRED');
  if (!Object.prototype.hasOwnProperty.call(purposeLabel, input.purposeKind)) throw new Error('INVALID_RECEIPT_PURPOSE');
  const plot = await db.plot.findUnique({ where: { plotNumber: input.plotNumber.trim() }, select: { id: true, plotNumber: true, tenures: { where: { validTo: null }, select: { userId: true } } } });
  if (!plot) throw new Error('PLOT_NOT_FOUND');
  if (!plot.tenures.some((tenure) => tenure.userId === actor.userId)) throw new Error('FORBIDDEN:PLOT_NOT_OWNED_BY_ACTOR');
  if (input.purposeKind === 'ELECTRICITY' && await hasDirectMosenergoContract(db, plot.id)) {
    return { status: 'DIRECT_MOSENERGO_CONTRACT' as const, payment: null, qrString: null, providerUrl: null };
  }
  const expectedCategory = input.purposeKind === 'MEMBERSHIP_FEE' ? 'MEMBERSHIP_FEE' : input.purposeKind === 'TARGET_FEE' ? 'ADDITIONAL_FEE' : 'ELECTRICITY';
  const charge = await db.charge.findUnique({ where: { id: input.chargeId }, include: { allocations: { where: { target: 'PRINCIPAL' } } } });
  if (!charge || charge.plotId !== plot.id || charge.category !== expectedCategory) throw new Error('INVALID_CHARGE_REFERENCE');
  const allocated = charge.allocations.reduce((sum, allocation) => sum.add(allocation.amountRub), new Prisma.Decimal(0));
  const outstanding = charge.principalRub.sub(allocated);
  if (outstanding.lessThanOrEqualTo(0)) throw new Error('CHARGE_ALREADY_PAID');
  const amount = new Prisma.Decimal(input.amountRub);
  if (!amount.equals(outstanding)) throw new Error('INVALID_RECEIPT_AMOUNT');
  const cents = amountKopecks(amount);
  const purpose = `${purposeLabel[input.purposeKind]} (участок №${plot.plotNumber})`;
  const existing = await db.payment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) {
    if (!existing.amountRub.equals(amount) || existing.method !== input.method || existing.plotNumber !== plot.plotNumber) throw new Error('IDEMPOTENCY_KEY_CONFLICT');
    return { status: 'EXISTING' as const, payment: existing, qrString: input.method === 'GOST_QR_RECEIPT' ? buildGostQrString(existing.amountRub, input.purposeKind, plot.plotNumber, input.payerName ?? '') : null, providerUrl: null, purpose };
  }
  let providerIntent: AcquiringIntent | undefined;
  if (input.method !== 'GOST_QR_RECEIPT') {
    const provider = acquiringProvider;
    if (!provider) throw new Error('ACQUIRING_PROVIDER_NOT_CONFIGURED');
    providerIntent = await provider.createIntent({ idempotencyKey: input.idempotencyKey, amount: amount.toFixed(2), currency: 'RUB', method: input.method, description: purpose, plotNumber: plot.plotNumber });
  }
  const payment = await db.payment.create({ data: {
    idempotencyKey: input.idempotencyKey, method: input.method, amountRub: amount, plotNumber: plot.plotNumber,
    externalId: providerIntent?.providerPaymentId,
    status: providerIntent ? 'PENDING' : 'AWAITING_MANUAL_REVIEW',
  }});
  await appendAuditLog(db, { actorId: actor.userId, action: 'PAYMENT_RECEIPT_CREATED', entity: 'Payment', entityId: payment.id, meta: { method: input.method, amountRub: amount.toFixed(2), amountKopecks: cents, plotNumber: plot.plotNumber, chargeId: charge.id, purpose }, ip });
  return {
    status: 'CREATED' as const, payment,
    qrString: input.method === 'GOST_QR_RECEIPT' ? buildGostQrString(amount, input.purposeKind, plot.plotNumber, input.payerName ?? '') : null,
    providerUrl: providerIntent?.redirectUrl ?? null,
    bank: input.method === 'GOST_QR_RECEIPT' ? bankDetails() : null,
    purpose, fiscalReceipt: null,
  };
}

export async function applyAcquiringWebhook(db: PrismaClient, provider: AcquiringProvider | null, headers: Record<string, string | string[] | undefined>, rawBody: string, ip?: string) {
  const activeProvider = provider ?? acquiringProvider;
  if (!activeProvider) throw new Error('ACQUIRING_PROVIDER_NOT_CONFIGURED');
  const event = await activeProvider.verifyWebhook(headers, rawBody);
  const initialPayment = await db.payment.findFirst({ where: { externalId: event.providerPaymentId } });
  if (!initialPayment) throw new Error('PAYMENT_NOT_FOUND');
  let payment: NonNullable<typeof initialPayment> = initialPayment;
  if (!new Prisma.Decimal(event.amountRub).equals(payment.amountRub) || event.currency !== 'RUB' || event.plotNumber !== payment.plotNumber) throw new Error('PROVIDER_PAYMENT_DETAILS_MISMATCH');
  if (event.status === 'SUCCEEDED' && (!event.fiscalReceiptId || !event.fiscalUrl || !event.fiscalUrl.startsWith('https://'))) throw new Error('FISCAL_RECEIPT_REQUIRED');

  // Compare-and-set the observed status so simultaneous callbacks cannot
  // overwrite a newer settlement. Re-read and re-evaluate after a lost race.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (payment.status === 'REFUNDED') return payment;
    if (payment.status === 'SUCCEEDED' && event.status === 'FAILED') return payment;
    if (event.status === 'REFUNDED' && payment.status !== 'SUCCEEDED') throw new Error('INVALID_PAYMENT_STATUS_TRANSITION');
    if (payment.status === event.status && payment.fiscalReceiptId === event.fiscalReceiptId && payment.fiscalUrl === event.fiscalUrl) return payment;

    const changed = await db.payment.updateMany({
      where: { id: payment.id, status: payment.status },
      data: { status: event.status, fiscalReceiptId: event.fiscalReceiptId, fiscalUrl: event.fiscalUrl },
    });
    if (changed.count === 1) {
      const updated = await db.payment.findUnique({ where: { id: payment.id } });
      if (!updated) throw new Error('PAYMENT_NOT_FOUND');
      await appendAuditLog(db, { action: 'PAYMENT_PROVIDER_WEBHOOK', entity: 'Payment', entityId: payment.id, meta: { providerEventId: event.eventId ?? null, status: event.status, fiscalReceiptId: event.fiscalReceiptId ?? null }, ip });
      return updated;
    }
    const latest: NonNullable<typeof initialPayment> | null = await db.payment.findUnique({ where: { id: payment.id } });
    if (!latest) throw new Error('PAYMENT_NOT_FOUND');
    payment = latest;
  }
  throw new Error('PAYMENT_STATUS_CONFLICT');
}

export async function confirmManualPayment(db: PrismaClient, actor: AuthenticatedActor, paymentId: string, input: { fiscalReceiptId?: string; fiscalUrl?: string }, ip?: string) {
  if (!hasPermission(actor.roles, 'payments:confirm_manual')) throw new Error('FORBIDDEN:payments:confirm_manual');
  const payment = await db.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new Error('PAYMENT_NOT_FOUND');
  if (payment.status !== 'AWAITING_MANUAL_REVIEW') throw new Error('PAYMENT_NOT_AWAITING_MANUAL_REVIEW');
  if (!input.fiscalReceiptId || !input.fiscalUrl || !input.fiscalUrl.startsWith('https://')) throw new Error('FISCAL_RECEIPT_LINK_REQUIRED');
  const updated = await db.payment.update({ where: { id: paymentId }, data: { status: 'SUCCEEDED', confirmedById: actor.userId, fiscalReceiptId: input.fiscalReceiptId, fiscalUrl: input.fiscalUrl } });
  await appendAuditLog(db, { actorId: actor.userId, action: 'PAYMENT_CONFIRMED', entity: 'Payment', entityId: paymentId, meta: { fiscalReceiptId: input.fiscalReceiptId, fiscalUrlPresent: true }, ip });
  return { ...updated, receiptUrl: updated.fiscalUrl };
}

export interface BankStatementImportResult { imported: number; duplicates: number; skipped: number; }
export async function importRshb1CClientBankExchange(db: PrismaClient, actor: AuthenticatedActor, fileText: string, ip?: string): Promise<BankStatementImportResult> {
  if (!hasPermission(actor.roles, 'payments:confirm_manual')) throw new Error('FORBIDDEN:payments:confirm_manual');
  if (fileText.includes('\u0000')) throw new Error('BANK_STATEMENT_ENCODING_INVALID');
  const bank = bankDetails();
  const blocks = fileText.split(/КонецДокумента\s*\r?\n/i).map((part) => part.trim()).filter(Boolean);
  let imported = 0, duplicates = 0, skipped = 0;
  for (const block of blocks) {
    const values = new Map<string, string>();
    for (const line of block.split(/\r?\n/)) {
      const index = line.indexOf('=');
      if (index > 0) values.set(line.slice(0, index), line.slice(index + 1).trim());
    }
    if (!/^Платежное поручение/i.test(values.get('СекцияДокумент') ?? '')) { skipped++; continue; }
    const amountRaw = values.get('Сумма');
    const documentNo = values.get('Номер');
    const dateRaw = values.get('Дата');
    const receiverAccount = values.get('ПолучательСчет');
    if (!amountRaw || !documentNo || !dateRaw || receiverAccount !== bank.settlementAccount) { skipped++; continue; }
    const amount = new Prisma.Decimal(amountRaw.replace(',', '.'));
    amountKopecks(amount);
    const dateParts = dateRaw.split('.');
    if (dateParts.length !== 3) { skipped++; continue; }
    const date = new Date(Date.UTC(Number(dateParts[2]), Number(dateParts[1]) - 1, Number(dateParts[0])));
    if (Number.isNaN(date.getTime())) { skipped++; continue; }
    const payerAccount = values.get('ПлательщикСчет') ?? '';
    const payer = values.get('Плательщик') ?? '';
    const purpose = values.get('НазначениеПлатежа') ?? '';
    const merchantOrderRef = purpose.match(/Заказ\s+СПК\s+([a-z0-9-]{8,36})/i)?.[1];
    if (merchantOrderRef) {
      const alreadyPaidOnline = await db.payment.findFirst({ where: { idempotencyKey: merchantOrderRef, amountRub: amount, status: 'SUCCEEDED' }, select: { id: true } });
      if (alreadyPaidOnline) { duplicates++; continue; }
    }
    const fingerprint = [bank.settlementAccount, dateRaw, documentNo, amount.toFixed(2), payerAccount].join(':');
    const idempotencyKey = `rshb:${createStatementKey(fingerprint)}`;
    try {
      await db.payment.create({ data: { idempotencyKey, method: 'BANK_TRANSFER_MANUAL', status: 'SUCCEEDED', amountRub: amount, externalId: `RSHB:${documentNo}` } });
      imported++;
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') { duplicates++; continue; }
      throw error;
    }
    await appendAuditLog(db, { actorId: actor.userId, action: 'RSHB_BANK_STATEMENT_PAYMENT_IMPORTED', entity: 'Payment', meta: { documentNo, date: date.toISOString(), amountRub: amount.toFixed(2), payer, purpose, payerAccountMasked: payerAccount.slice(-4) }, ip });
  }
  return { imported, duplicates, skipped };
}
function createStatementKey(value: string) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
