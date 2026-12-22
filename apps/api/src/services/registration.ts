import { createHash, randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { PrismaClient } from '@spk/db';
import { appendAuditLog } from '@spk/audit';
import { ROLE_CODES, type RoleCode } from '@spk/permissions';
import { requirePermission, type AuthenticatedActor } from './authorization.js';
import { sendExternalNotification } from './notifications.js';

const selfAssignable = new Set<RoleCode>(['GARDENER_MEMBER','USER_NON_MEMBER']);
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
export const PDN_POLICY_VERSION = '2026-12-v1';
const phonePattern = /^\+[1-9]\d{7,14}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type DeliveryStatus = 'sent'|'not_configured'|'failed';
export type RegistrationRuntime = {
  now?: () => Date;
  generateCode?: () => string;
  deliverEmail?: (to: string, code: string) => Promise<DeliveryStatus>;
  deliverPhone?: (to: string, code: string) => Promise<DeliveryStatus>;
};

async function deliverEmail(to: string, code: string): Promise<DeliveryStatus> {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASSWORD || !process.env.SMTP_FROM) return 'not_configured';
  try {
    const nodemailer = await import('nodemailer');
    const transport = nodemailer.default.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: process.env.SMTP_SECURE === 'true', auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } });
    await transport.sendMail({ from: process.env.SMTP_FROM, to, subject: 'Код подтверждения СПК Хорошово-1', text: `Код подтверждения: ${code}. Срок действия — 10 минут.` });
    return 'sent';
  } catch { return 'failed'; }
}
async function deliverPhone(to: string, code: string): Promise<DeliveryStatus> {
  if (!process.env.SMS_GATEWAY_URL || !process.env.SMS_GATEWAY_TOKEN) return 'not_configured';
  try {
    const response = await fetch(process.env.SMS_GATEWAY_URL, { method: 'POST', headers: { authorization: `Bearer ${process.env.SMS_GATEWAY_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify({ to, message: `Код подтверждения СПК: ${code}` }), signal: AbortSignal.timeout(8000) });
    return response.ok ? 'sent' : 'failed';
  } catch { return 'failed'; }
}

export async function createRegistration(
  db: PrismaClient,
  input: { fullName?: string; plotNumber?: string; membershipStatus?: string; plotRelation?: string; phone?: string; email?: string; password?: string; requestedRole?: string; consentAccepted?: boolean },
  ip?: string,
  runtime: RegistrationRuntime = {},
) {
  const fullName = input.fullName?.trim().replace(/\s+/g, ' ') ?? '', plotNumber = input.plotNumber?.trim() ?? '', membershipStatus = input.membershipStatus ?? 'UNKNOWN', plotRelation = input.plotRelation ?? 'UNKNOWN', phone = input.phone?.trim() ?? '', email = input.email?.trim().toLowerCase() ?? '', requestedRole: RoleCode = 'GARDENER_MEMBER';
  if (input.consentAccepted !== true) throw new Error('PDN_CONSENT_REQUIRED');
  if ((fullName && (fullName.length < 5 || fullName.length > 160 || !/^[\p{L}][\p{L}\s.'’-]+$/u.test(fullName))) || !plotNumber || plotNumber.length > 32 || (membershipStatus !== 'UNKNOWN' && !['MEMBER','NON_MEMBER'].includes(membershipStatus)) || (plotRelation !== 'UNKNOWN' && !['OWNER','TENANT','FAMILY_MEMBER','GARDENER'].includes(plotRelation)) || !phonePattern.test(phone) || !emailPattern.test(email) || email.length > 254 || !input.password || input.password.length < 12 || input.password.length > 128) throw new Error('REGISTRATION_INPUT_INVALID');
  if (!selfAssignable.has(requestedRole)) throw new Error('REGISTRATION_ROLE_NOT_SELF_ASSIGNABLE');
  const plot = await db.plot.findUnique({ where: { plotNumber }, select: { id: true } });
  if (!plot) throw new Error('REGISTRATION_PLOT_NOT_FOUND');
  const duplicate = await db.registrationRequest.findFirst({ where: { approvalStatus: 'pending_approval', OR: [{ phone }, { email }] }, select: { id: true } });
  const existingUser = await db.user.findFirst({ where: { OR: [{ phone }, { email }] }, select: { id: true } });
  if (duplicate || existingUser) throw new Error('REGISTRATION_ALREADY_EXISTS');
  const passwordHash = await bcrypt.hash(input.password, 12);
  const acceptedAt = (runtime.now ?? (() => new Date()))();
  const request = await db.$transaction(async tx => {
    const created = await tx.registrationRequest.create({ data: { fullName, plotNumber, membershipStatus, plotRelation, phone, email, passwordHash, requestedRole, consentAcceptedAt: acceptedAt, consentPolicyVersion: PDN_POLICY_VERSION, consentSource: 'registration' } });
    await appendAuditLog(tx, { action: 'PDN_CONSENT_GRANTED', entity: 'RegistrationRequest', entityId: created.id, meta: { policyVersion: PDN_POLICY_VERSION, source: 'registration' }, ip });
    return created;
  });
  const generateCode = runtime.generateCode ?? (() => String(randomInt(100000, 1000000)));
  const emailCode = generateCode(), phoneCode = generateCode();
  const expiresAt = new Date((runtime.now ?? (() => new Date()))().getTime() + 10 * 60_000);
  await db.verificationCode.createMany({ data: [{ requestId: request.id, channel: 'email', codeHash: sha(emailCode), expiresAt }, { requestId: request.id, channel: 'phone', codeHash: sha(phoneCode), expiresAt }] });
  const [emailDelivery, phoneDelivery] = await Promise.all([
    (runtime.deliverEmail ?? deliverEmail)(email, emailCode),
    (runtime.deliverPhone ?? deliverPhone)(phone, phoneCode),
  ]);
  await appendAuditLog(db, { action: 'AUTH_REGISTRATION_REQUESTED', entity: 'RegistrationRequest', entityId: request.id, meta: { requestedRole, membershipStatus, plotRelation, emailDelivery, phoneDelivery }, ip });
  await sendExternalNotification({ event: 'registration.submitted', entityId: request.id, summary: 'Поступила новая заявка на регистрацию; требуется проверка администратором.' });
  // Verification codes are deliberately never included in the public API result.
  return { requestId: request.id, approvalStatus: 'pending_approval' as const, delivery: { email: emailDelivery, phone: phoneDelivery } };
}

export async function verifyRegistrationContact(db: PrismaClient, input: { requestId?: string; channel?: 'email'|'phone'; code?: string }, ip?: string, now = new Date()) {
  if (!input.requestId || !['email','phone'].includes(input.channel ?? '') || !/^\d{6}$/.test(input.code ?? '')) throw new Error('VERIFICATION_INPUT_INVALID');
  const request = await db.registrationRequest.findUnique({ where: { id: input.requestId } });
  if (!request || request.approvalStatus !== 'pending_approval') throw new Error('REGISTRATION_REQUEST_NOT_FOUND');
  const code = await db.verificationCode.findFirst({ where: { requestId: request.id, channel: input.channel, consumedAt: null, expiresAt: { gt: now } }, orderBy: { expiresAt: 'desc' } });
  if (!code || code.attempts >= 5) throw new Error('VERIFICATION_CODE_EXPIRED_OR_LOCKED');
  if (code.codeHash !== sha(input.code!)) {
    await db.verificationCode.update({ where: { id: code.id }, data: { attempts: { increment: 1 } } });
    await appendAuditLog(db, { action: 'AUTH_CONTACT_VERIFICATION_FAILED', entity: 'RegistrationRequest', entityId: request.id, meta: { channel: input.channel }, ip });
    throw new Error('VERIFICATION_CODE_INVALID');
  }
  await db.$transaction(async tx => {
    await tx.verificationCode.update({ where: { id: code.id }, data: { consumedAt: now } });
    await tx.registrationRequest.update({ where: { id: request.id }, data: input.channel === 'email' ? { emailVerifiedAt: now } : { phoneVerifiedAt: now } });
    await appendAuditLog(tx, { action: 'AUTH_CONTACT_VERIFIED', entity: 'RegistrationRequest', entityId: request.id, meta: { channel: input.channel }, ip });
  });
  return { verified: true, channel: input.channel };
}

export async function listRegistrationRequests(db: PrismaClient, actor: AuthenticatedActor) {
  requirePermission(actor, 'users:manage');
  return db.registrationRequest.findMany({ orderBy: { createdAt: 'desc' }, take: 200, select: { id: true, fullName: true, plotNumber: true, membershipStatus: true, plotRelation: true, phone: true, email: true, requestedRole: true, emailVerifiedAt: true, phoneVerifiedAt: true, esiaVerifiedAt: true, approvalStatus: true, createdAt: true } });
}

export async function decideRegistration(db: PrismaClient, actor: AuthenticatedActor, requestId: string, decision: 'approve'|'reject', ip?: string) {
  requirePermission(actor, 'users:manage');
  const request = await db.registrationRequest.findUnique({ where: { id: requestId } });
  if (!request || request.approvalStatus !== 'pending_approval') throw new Error('REGISTRATION_REQUEST_NOT_PENDING');
  if (decision === 'approve') {
    if (!request.emailVerifiedAt || !request.phoneVerifiedAt) throw new Error('REGISTRATION_CONTACTS_NOT_VERIFIED');
    const requestedRole = request.requestedRole as RoleCode;
    // A public registration is not evidence of membership or election/appointment.
    // Grant the least-privileged non-member cabinet role; membership and office roles
    // are assigned separately only after documentary verification.
    const role: RoleCode = 'USER_NON_MEMBER';
    const user = await db.$transaction(async tx => {
      const plot = await tx.plot.findUnique({where:{plotNumber:request.plotNumber},select:{id:true,ownerPhone:true,ownerFullName:true,ownerUserId:true}});
      const created = await tx.user.create({ data: { email: request.email, phone: request.phone, fullName: request.fullName?.trim() || (plot?.ownerPhone===request.phone&&plot.ownerFullName?.trim()?plot.ownerFullName:`Участник участка ${request.plotNumber}`), passwordHash: request.passwordHash, activeRole: role, consentAcceptedAt: request.consentAcceptedAt, consentPolicyVersion: request.consentPolicyVersion, consentSource: request.consentSource } });
      if(plot&&plot.ownerPhone===request.phone&&!plot.ownerUserId){
        await tx.plot.update({where:{id:plot.id},data:{ownerUserId:created.id}});
        const activeTenure=await tx.plotTenure.findFirst({where:{plotId:plot.id,validTo:null},select:{id:true}});
        // A verified phone match links the account to the existing contact record only;
        // it is not a title document and must not create a verified ownership tenure.
        if(!activeTenure)await tx.plotTenure.create({data:{plotId:plot.id,userId:created.id,rightKind:'UNKNOWN',validFrom:request.consentAcceptedAt??new Date()}});
      }
      await tx.userRole.create({ data: { userId: created.id, role } });
      await tx.registrationRequest.update({ where: { id: request.id }, data: { approvalStatus: 'approved' } });
      await appendAuditLog(tx, { actorId: actor.userId, action: 'AUTH_REGISTRATION_APPROVED', entity: 'RegistrationRequest', entityId: request.id, meta: { requestedRole, grantedRole: role, authorityVerified: false }, ip });
      return created;
    });
    await sendExternalNotification({ event: 'registration.decided', entityId: request.id, summary: 'Заявка рассмотрена и одобрена; доступ выдан в пределах подтверждённого статуса.' });
    return { approvalStatus: 'approved', userId: user.id, requestedRole, grantedRole: role, authorityVerified: false };
  }
  await db.$transaction(async tx => {
    await tx.registrationRequest.update({ where: { id: request.id }, data: { approvalStatus: 'rejected' } });
    await appendAuditLog(tx, { actorId: actor.userId, action: 'AUTH_REGISTRATION_REJECTED', entity: 'RegistrationRequest', entityId: request.id, ip });
  });
  await sendExternalNotification({ event: 'registration.decided', entityId: request.id, summary: 'Заявка рассмотрена и отклонена.' });
  return { approvalStatus: 'rejected' };
}
