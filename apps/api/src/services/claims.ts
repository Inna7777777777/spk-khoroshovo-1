import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@spk/db';
import type { ClaimDeliveryChannel, ClaimDeliveryStatus, ClaimDocumentInput, ClaimDocumentPreview } from '@spk/contracts';
import { appendAuditLog } from '@spk/audit';
import { fanOutExternalMessengers } from './messengers.js';
import { calculateChargePenalty } from './billing.js';
import { sendSmtpMail, smtpIsConfigured } from './smtp-mail.js';
import { requirePermission, type AuthenticatedActor } from './authorization.js';

const money = (value: Prisma.Decimal) => value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
const dateRu = (value: Date) => new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeZone: 'Europe/Moscow' }).format(value);
function parseDate(value: string | undefined, code: string): Date {
  if (!value) throw new Error(code);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error(code);
  return date;
}
function parsePeriod(value: string): { label: string; dueDate: Date } {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);
  if (!match) throw new Error('CLAIM_PERIOD_MUST_BE_YYYY_MM');
  const year = Number(match[1]); const month = Number(match[2]);
  return { label: `${match[1]}-${match[2]}`, dueDate: new Date(Date.UTC(year, month, 10)) };
}
function bankDetails(): Record<string, string> | null {
  const raw = process.env.SPK_BANK_DETAILS_JSON;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const allowed = ['recipient', 'bankName', 'account', 'bik', 'correspondentAccount', 'inn', 'kpp'];
    const result = Object.fromEntries(allowed.flatMap(key => typeof parsed[key] === 'string' && parsed[key].trim() ? [[key, parsed[key].trim()]] : []));
    return Object.keys(result).length ? result : null;
  } catch { return null; }
}
function formatBankDetails(details: Record<string, string> | null): string {
  if (!details) return 'Реквизиты расчётного счёта не заполнены в серверных настройках СПК. Запросите актуальные реквизиты у бухгалтерии; платёж по неподтверждённым реквизитам не производите.';
  const labels: Record<string, string> = { recipient: 'Получатель', bankName: 'Банк', account: 'Расчётный счёт', bik: 'БИК', correspondentAccount: 'Корреспондентский счёт', inn: 'ИНН', kpp: 'КПП' };
  return Object.entries(details).map(([key, value]) => `${labels[key] ?? key}: ${value}`).join('\n');
}
function validateInput(input: ClaimDocumentInput) {
  if (!['PAYMENT_NOTICE', 'PRETRIAL_CLAIM'].includes(input.documentType)) throw new Error('CLAIM_DOCUMENT_TYPE_INVALID');
  if (!['SPK_MEMBER', 'NON_MEMBER_RIGHTHOLDER'].includes(input.recipientStatus)) throw new Error('CLAIM_RECIPIENT_STATUS_INVALID');
  if (!input.recipientName?.trim() || input.recipientName.trim().length > 240) throw new Error('CLAIM_RECIPIENT_NAME_REQUIRED');
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(input.principalRub)) throw new Error('CLAIM_AMOUNT_INVALID');
  const principal = new Prisma.Decimal(input.principalRub.replace(',', '.'));
  if (!principal.isFinite() || principal.lessThanOrEqualTo(0)) throw new Error('CLAIM_AMOUNT_INVALID');
  const period = parsePeriod(input.period);
  return { principal, period };
}

export async function previewClaimDocument(db: PrismaClient, actor: AuthenticatedActor, input: ClaimDocumentInput, recordAudit = true): Promise<ClaimDocumentPreview> {
  requirePermission(actor, 'claims:manage');
  const { principal, period } = validateInput(input);
  const auditPreview = async (preview: ClaimDocumentPreview) => {
    if (recordAudit) await appendAuditLog(db, {
      actorId: actor.userId, action: 'CLAIM_DOCUMENT_PREVIEW', entity: 'ClaimDocument', entityId: preview.documentNumber,
      meta: { documentType: preview.documentType, recipientStatus: preview.recipientStatus, recipientUserId: input.recipientUserId ?? null, principalRub: preview.principalRub, penaltyRub: preview.penaltyRub, totalRub: preview.totalRub, channel: null, status: 'PREVIEWED' },
    });
    return preview;
  };
  const documentDate = input.documentDate ? parseDate(input.documentDate, 'CLAIM_DOCUMENT_DATE_INVALID') : new Date();
  const number = input.documentNumber?.trim() || `СПК-${documentDate.toISOString().slice(0,10).replace(/-/g,'')}-${randomUUID().slice(0,8).toUpperCase()}`;
  const isMember = input.recipientStatus === 'SPK_MEMBER';
  const bank = bankDetails();
  let dueDate: Date;
  let penalty = new Prisma.Decimal(0);
  let penaltyNote = '';
  if (input.documentType === 'PAYMENT_NOTICE') {
    dueDate = period.dueDate;
  } else {
    dueDate = parseDate(input.dueDate, 'CLAIM_OVERDUE_DUE_DATE_REQUIRED');
    if (!input.voluntaryDueDate) throw new Error('CLAIM_VOLUNTARY_DUE_DATE_REQUIRED');
    const voluntaryDueDate = parseDate(input.voluntaryDueDate, 'CLAIM_VOLUNTARY_DUE_DATE_INVALID');
    if (voluntaryDueDate < documentDate) throw new Error('CLAIM_VOLUNTARY_DUE_DATE_IN_PAST');
    if (isMember) {
      const tariff = await db.tariffVersion.findFirst({
        where: { category: 'MEMBERSHIP_FEE', effectiveFrom: { lte: dueDate }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: dueDate } }] },
        orderBy: { effectiveFrom: 'desc' },
      });
      if (tariff && tariff.graceMonths >= 2) {
        const result = calculateChargePenalty({
          category: 'MEMBERSHIP_FEE', principalRub: principal, capBaseRub: principal, dueDate,
          asOf: documentDate, dailyRate: tariff.dailyPenaltyRate, graceMonths: tariff.graceMonths,
          maxPenaltyRatio: tariff.maxPenaltyRatio ?? new Prisma.Decimal(100), maxPenaltyDays: tariff.maxPenaltyDays,
        });
        penalty = result.penaltyRub;
        penaltyNote = `Пени рассчитаны по действующей конфигурации тарифа после льготного периода: ${result.overdueDays} дн.`;
      } else {
        penaltyNote = 'Пени не рассчитаны: действующая конфигурация тарифа с уставным льготным периодом не найдена. Проверьте тариф до выставления суммы пеней.';
      }
    } else {
      penaltyNote = 'Пени не начисляются: получатель является правообладателем, не являющимся членом СПК.';
    }
    const total = principal.add(penalty);
    const legal = isMember
      ? 'Получатель — член СПК. Правовое основание: ст. 14 Федерального закона от 29.07.2017 № 217-ФЗ и п. 6.3 Устава СПК. Уставные пени могут начисляться только в соответствии с действующими положениями Устава и проверенным расчётом.'
      : 'Получатель — правообладатель, не являющийся членом СПК. Обязанность участвовать в расходах определяется ч. 3 ст. 5 Федерального закона от 29.07.2017 № 217-ФЗ. Уставные пени к такому получателю не начисляются.';
    const text = [
      'ДОСУДЕБНАЯ ПРЕТЕНЗИЯ О ПОГАШЕНИИ ЗАДОЛЖЕННОСТИ',
      `№ ${number} от ${dateRu(documentDate)}`,
      '',
      `Получатель: ${input.recipientName.trim()}`,
      input.recipientAddress?.trim() ? `Адрес: ${input.recipientAddress.trim()}` : '',
      `Период задолженности: ${period.label}`,
      `Основной долг: ${money(principal)} руб.`,
      `Пени: ${money(penalty)} руб.`,
      `Итого к погашению: ${money(total)} руб.`,
      penaltyNote,
      '',
      legal,
      '',
      `Просим добровольно погасить задолженность не позднее ${dateRu(voluntaryDueDate)}. При непогашении задолженности СПК оставляет за собой право обратиться в суд за защитой нарушенных прав и взысканием подтверждённой задолженности.`,
      '',
      'Председатель СПК «Хорошово-1»',
    ].filter(Boolean).join('\n');
    return auditPreview({ documentType: input.documentType, recipientStatus: input.recipientStatus, documentNumber: number, documentDate: documentDate.toISOString(), period: period.label, principalRub: money(principal), penaltyRub: money(penalty), totalRub: money(total), dueDate: dueDate.toISOString(), text, bankDetailsConfigured: Boolean(bank) });
  }
  const total = principal;
  const statusText = isMember
    ? 'Получатель — член СПК. Основание начисления и срок оплаты: п. 6.3 Устава СПК и ст. 14 Федерального закона от 29.07.2017 № 217-ФЗ.'
    : 'Получатель — правообладатель, не являющийся членом СПК. Основание участия в расходах: ч. 3 ст. 5 Федерального закона от 29.07.2017 № 217-ФЗ. Уставные пени не начисляются.';
  const text = [
    'УВЕДОМЛЕНИЕ ОБ ОПЛАТЕ',
    `№ ${number} от ${dateRu(documentDate)}`,
    '',
    `Получатель: ${input.recipientName.trim()}`,
    input.recipientAddress?.trim() ? `Адрес: ${input.recipientAddress.trim()}` : '',
    `Период начисления: ${period.label}`,
    `Сумма взноса / платы: ${money(principal)} руб.`,
    `Срок оплаты: не позднее 10-го числа следующего месяца (${dateRu(dueDate)}).`,
    statusText,
    '',
    'Реквизиты для оплаты:',
    formatBankDetails(bank),
    '',
    'При возникновении вопросов обратитесь в бухгалтерию СПК.',
  ].filter(Boolean).join('\n');
  return auditPreview({ documentType: input.documentType, recipientStatus: input.recipientStatus, documentNumber: number, documentDate: documentDate.toISOString(), period: period.label, principalRub: money(principal), penaltyRub: '0.00', totalRub: money(total), dueDate: dueDate.toISOString(), text, bankDetailsConfigured: Boolean(bank) });
}

export async function sendClaimDocument(db: PrismaClient, actor: AuthenticatedActor, input: ClaimDocumentInput & { channel: ClaimDeliveryChannel }, ip?: string) {
  requirePermission(actor, 'claims:manage');
  const preview = await previewClaimDocument(db, actor, input, false);
  let status: ClaimDeliveryStatus;
  if (input.channel === 'REGISTERED_MAIL') {
    status = 'PREPARED_FOR_POST';
  } else if (input.channel === 'EMAIL') {
    const recipientEmail = input.recipientEmail?.trim() || (input.recipientUserId ? (await db.user.findUnique({ where: { id: input.recipientUserId }, select: { email: true } }))?.email ?? undefined : undefined);
    if (!smtpIsConfigured()) status = 'NOT_CONFIGURED';
    else if (!recipientEmail || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(recipientEmail)) status = 'NOT_LINKED';
    else {
      try {
        await sendSmtpMail({ to: recipientEmail, subject: preview.documentType === 'PAYMENT_NOTICE' ? 'Уведомление об оплате — СПК «Хорошово-1»' : 'Досудебная претензия — СПК «Хорошово-1»', text: preview.text });
        status = 'SENT';
      } catch { status = 'FAILED'; }
    }
  } else if (!input.recipientUserId) {
    status = 'NOT_LINKED';
  } else {
    const channel = input.channel.toLowerCase() as 'max' | 'vk' | 'telegram' | 'whatsapp';
    const results = await fanOutExternalMessengers({
      db, userId: input.recipientUserId, meetingId: 'claim-' + preview.documentNumber.replace(/[^a-zA-Z0-9_-]/g, '_'),
      subject: preview.documentType === 'PAYMENT_NOTICE' ? 'Уведомление об оплате' : 'Досудебная претензия',
      text: preview.text, idempotencyKey: 'claim-' + randomUUID(), channels: [channel],
    });
    const result = results[0];
    status = result?.status === 'SENT' ? 'SENT' : result?.status === 'NOT_LINKED' ? 'NOT_LINKED' : result?.status === 'FAILED' ? 'FAILED' : 'NOT_CONFIGURED';
  }
  await appendAuditLog(db, {
    actorId: actor.userId, action: 'CLAIM_DOCUMENT_SEND', entity: 'ClaimDocument', entityId: preview.documentNumber,
    meta: { documentType: preview.documentType, recipientStatus: preview.recipientStatus, recipientUserId: input.recipientUserId ?? null, principalRub: preview.principalRub, penaltyRub: preview.penaltyRub, totalRub: preview.totalRub, channel: input.channel, status },
    ip,
  });
  return { ...preview, channel: input.channel, status };
}

export async function listClaimHistory(db: PrismaClient, actor: AuthenticatedActor) {
  requirePermission(actor, 'claims:manage');
  const rows = await db.auditLog.findMany({
    where: { action: { in: ['CLAIM_DOCUMENT_SEND', 'CLAIM_DOCUMENT_PREVIEW'] }, entity: 'ClaimDocument' },
    orderBy: { createdAt: 'desc' }, take: 200,
    select: { id: true, entityId: true, metaJson: true, createdAt: true },
  });
  return rows.map(row => ({ id: row.id, documentNumber: row.entityId, ...(row.metaJson as Record<string, unknown>), createdAt: row.createdAt.toISOString() }));
}
