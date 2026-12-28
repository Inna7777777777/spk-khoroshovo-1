import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { pdnOperatorConfig, pdnConsentPurposes, pdnConsentOperatorProfileDefaults } from './services/pdn-operator-config.js';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { buildDocumentStoragePath, createReadPresignedUrl, readStoredDocument, removeStoredDocument, storageDriver, writeStoredDocument } from './services/document-storage.js';
import { createCaptcha, verifyCaptcha, getCaptchaPublicConfig } from './services/captcha.js';
import { createRegistration, verifyRegistrationContact, listRegistrationRequests, decideRegistration, publicRegistrationErrorCode } from './services/registration.js';
import { confirmExistingPlotOwner, transferUnassignedPlot } from './services/plot-allocation.js';
import { appendAuditLog } from '@spk/audit';
import { PrismaClient, type Prisma } from '@spk/db';
import { ROLE_CODES, hasPermission, type RoleCode } from '@spk/permissions';
import type { ChargeCategoryContract } from '@spk/contracts';
import { authenticateSession, clearSessionCookie, issueSessionToken, refreshSessionCookie, revokeCurrentSession, setSessionCookie, tryAuthenticateSession, validateLoginPassword } from './middleware/session.js';
import { isExpectedSessionRejection } from './middleware/session-errors.js';
import { isPublicRoute } from './middleware/public-routes.js';
import { buildRobotsTxt, buildSitemapXml, isIndexableSeoOrigin, isSeoIndexingEnabled } from './services/seo.js';
import { BoundedRateLimiter } from './middleware/request-rate-limit.js';
import { canReadAllPlots, isPlatformAdmin, permissionsForRoles, requirePermission } from './services/authorization.js';
import { generatePeriodCharges, accrueVerifiedElectricity, accrueChargePenalty, listCharges } from './services/billing.js';
import { listCalendarEvents, createCalendarEvent } from './services/calendar.js';
import { listChannelMessages, createChannelMessage, moderateChannelMessage } from './services/chat.js';
import { searchPrivateChatContacts, listPrivateConversations, createPrivateConversation, addPrivateConversationMember, removePrivateConversationMember, listPrivateMessages, createPrivateMessage, editPrivateMessage, softDeletePrivateMessage, markPrivateConversationRead, togglePrivateMessageReaction, downloadPrivateMessageAttachment } from './services/private-chat.js';
import { listForumTopics, createForumReply, toggleForumTopicLike, normalizeForumCategory } from './services/forum.js';
import { getMemberCabinet, getNonMemberCabinet, getManagementCabinet } from './services/cabinets.js';
import { registerWeatherRoutes, getSpkWeatherSafe } from './services/weather.js';
import { checkLiveKitConnection, issueCallAccess, issueGuestCallAccess, startCallRecording, stopCallRecording } from './services/calls.js';
import { previewClaimDocument, sendClaimDocument, listClaimHistory } from './services/claims.js';
import { beginEsiaLogin, completeEsiaLogin, esiaStatus, recordEsiaAttempt } from './services/esia.js';
import { createAppeal, listMyAppeals, listAppealsInbox, getAppeal, replyToAppeal, setAppealStatus } from './services/appeals.js';
import { createPaymentReceipt, confirmManualPayment, applyAcquiringWebhook, importRshb1CClientBankExchange, configureAcquiringProvider, paymentCapabilities } from './services/receipts.js';
import { createAcquiringProvider } from './services/acquiring/index.js';
import { createVotingReceipt } from './services/voting-receipts.js';
import { mfaStatus, beginMfaSetup, confirmMfaSetup, disableMfa, createMfaLoginChallenge, verifyMfaLoginChallenge } from './services/mfa.js';
import { queueMeetingAgendaNotice, generateMeetingProtocolDraft, deliverAgendaNotice, type AgendaNoticeQueue } from './services/meeting-docs.js';
import { handleMaxWebhook, createMaxBindingChallenge, configureMaxConversationLinkStore } from './services/max-notifier.js';
import { getMessengerBotPublicConfig, handleMessengerWebhook, verifyWhatsAppSubscription, configureMessengerWebhookStore } from './services/messenger-webhooks.js';
import { configureMessengerRuntime } from './services/messengers.js';
import { PrismaMessengerBindingStore } from './services/messenger-binding-store.js';
import { PrismaMaxConversationLinkStore } from './services/max-link-store.js';
import { oneCStatus, parseOneCFile, syncOneC } from './services/oneC.js';
import { konturStatus, readKonturReports, syncKontur } from './services/kontur.js';
import { IMPORT_MIME, MAX_IMPORT_BYTES } from './services/document-import.js';
import {LANDING_SECTIONS,canEditLandingSection,validateLandingSectionPayload,savePublicLandingSection,sanitizePublicLandingContent,sanitizePublicText,portalGateCameraSettings,loadPublicLandingDefaults,mergePublicLandingSections} from './services/public-landing.js';
import { sendExternalNotification } from './services/notifications.js';
import { registerIdempotencyHooks } from './services/idempotency.js';
import { accountantDocumentAccessWhere, auditorDocumentUploadError, boardDocumentAccessWhere, documentAccessByIdWhere, rightsholderDocumentVisibilityRole } from './services/document-access.js';
import { answerAssistant, assistantProviderStatus } from './services/assistant.js';
import { registerMcpRoute } from './services/mcp.js';
import { canReadPaymentStatus } from './services/payment-access.js';
import { recognizeDocumentOcr, MAX_OCR_BYTES } from './services/ocr.js';
import { createRealtimeWebSocketGateway, realtimeCollectionForMutation } from './services/realtime-websocket.js';
import { issueMediaMtxToken, verifyMediaMtxRequest } from './services/mediamtx-auth.js';

async function bcryptHash(value: string, rounds = 12): Promise<string> {
  const mod = await import('bcryptjs');
  const hash = mod.hash ?? mod.default?.hash;
  if (typeof hash !== 'function') throw new Error('bcryptjs.hash is unavailable');
  return hash(value, rounds);
}

type StoredDocumentMeta = { id: string; category: string; documentYear: number | null; plotNumber: string | null };
async function createStoredDocumentVersion(
  tx: Prisma.TransactionClient,
  document: StoredDocumentMeta,
  input: { fileName: string; mimeType: string; bytes: Buffer; sha256: string; uploadedById: string; versionNo: number },
) {
  const driver = storageDriver();
  const versionId = randomUUID();
  const storagePath = driver !== 'db' ? buildDocumentStoragePath({
    documentYear: document.documentYear, category: document.category, plotNumber: document.plotNumber,
    versionId, versionNo: input.versionNo, fileName: input.fileName,
  }) : null;
  if (storagePath) await writeStoredDocument(storagePath, input.bytes);
  try {
    return await tx.documentVersion.create({ data: {
      id: versionId, documentId: document.id, versionNo: input.versionNo,
      s3Key: driver === 's3' ? 's3:' + storagePath : storagePath ? 'fs:' + storagePath : 'db:' + input.sha256,
      storagePath, uploadedById: input.uploadedById, fileName: input.fileName,
      mimeType: input.mimeType, sizeBytes: input.bytes.length, sha256: input.sha256,
      content: driver === 'db' ? new Uint8Array(input.bytes) : null,
    } });
  } catch (error) {
    if (storagePath) await removeStoredDocument(storagePath).catch(() => undefined);
    throw error;
  }
}

export const prisma = new PrismaClient();
configureMaxConversationLinkStore(new PrismaMaxConversationLinkStore(prisma));
configureMessengerWebhookStore(new PrismaMessengerBindingStore(prisma));
configureMessengerRuntime(prisma, new PrismaMessengerBindingStore(prisma));
configureAcquiringProvider(createAcquiringProvider());
export const app = Fastify({
  trustProxy: true,
  logger: {
    level: process.env.LOG_LEVEL ?? 'info',
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers.authorization',
        'req.headers["set-cookie"]',
        'req.headers["x-api-key"]',
        'req.headers["x-auth-token"]',
        'res.headers["set-cookie"]',
        'req.cookies',
        'req.body.cookie',
        'req.body.password',
        'req.body.currentPassword',
        'req.body.newPassword',
        'req.body.phone',
        'req.body.payerPhone',
        'req.body.contactPhone',
        'req.body.token',
        'req.body.accessToken',
        'req.body.refreshToken',
        'req.body.secret',
        'req.body.apiKey',
        'req.body.*.cookie',
        'req.body.*.password',
        'req.body.*.phone',
        'req.body.*.token',
        'req.body.*.accessToken',
        'req.body.*.refreshToken',
        'req.query.cookie',
        'req.query.password',
        'req.query.token',
        'req.query.secret',
        'req.query.phone',
        'req.params.cookie',
        'req.params.password',
        'req.params.token',
        'req.params.secret',
        'req.params.phone',
        'req.headers["x-session-token"]',
        'req.headers["x-csrf-token"]',
      ],
      censor: '[REDACTED]',
    },
  },
  bodyLimit: 22 * 1024 * 1024,
});

// In-memory per-client throttling. This remains process-local, but its storage is
// strictly bounded so high-cardinality traffic cannot grow the API heap indefinitely.
const requestRateLimiter = new BoundedRateLimiter(10_000);
const publicGuestCallRateLimiter = new BoundedRateLimiter(5_000);
const publicAssistantRateLimiter = new BoundedRateLimiter(5_000);
const RATE_WINDOWS = {
  auth: { limit: 8, windowMs: 15 * 60 * 1000 },
  authIp: { limit: 40, windowMs: 15 * 60 * 1000 },
  register: { limit: 5, windowMs: 15 * 60 * 1000 },
  registerIp: { limit: 20, windowMs: 15 * 60 * 1000 },
  general: { limit: 240, windowMs: 60 * 1000 },
  media: { limit: 2400, windowMs: 60 * 1000 },
} as const;
function rateClass(path: string) {
  if (path === '/api/internal/mediamtx-auth' || path === '/api/internal/mediamtx-gateway-auth') return 'media';
  if (/^\/api\/auth\/(?:login|mfa\/verify|mfa\/challenge)$/.test(path)) return 'auth';
  if (/^\/api\/auth\/(?:register|verify-contact)$/.test(path)) return 'register';
  return 'general';
}
app.addHook('preValidation', async (request, reply) => {
  const path = request.url.split('?')[0] ?? '/';
  const group = rateClass(path);
  if (group === 'media') {
    const retryAfter = requestRateLimiter.consume(`media:${request.ip}`, RATE_WINDOWS.media);
    if (retryAfter !== null) {
      reply.header('Retry-After', String(retryAfter));
      return reply.code(429).send({ error: 'RATE_LIMITED', retryAfterSeconds: retryAfter });
    }
    return;
  }
  const body = request.body && typeof request.body === 'object' ? request.body as Record<string, unknown> : {};
  const identity = String(group === 'auth' ? body.login ?? body.phone ?? 'unknown' : body.phone ?? body.email ?? 'unknown').trim().toLowerCase().slice(0, 160);
  const policies = group === 'auth'
    ? [[`auth-ip:${request.ip}`, RATE_WINDOWS.authIp], [`auth-account:${request.ip}:${identity}`, RATE_WINDOWS.auth]] as const
    : group === 'register'
      ? [[`register-ip:${request.ip}`, RATE_WINDOWS.registerIp], [`register-account:${request.ip}:${identity}`, RATE_WINDOWS.register]] as const
      : [[`general:${request.ip}`, RATE_WINDOWS.general]] as const;
  for (const [key, policy] of policies) {
    const retryAfter = requestRateLimiter.consume(key, policy);
    if (retryAfter !== null) {
      reply.header('Retry-After', String(retryAfter));
      return reply.code(429).send({ error: 'RATE_LIMITED', retryAfterSeconds: retryAfter });
    }
  }
});
app.addHook('onSend', async (request, reply, payload) => {
  const responsePath = request.url.split('?')[0] ?? '/';
  if (responsePath.startsWith('/api/')) reply.header('X-Robots-Tag', 'noindex, nofollow, noarchive');
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('X-Frame-Options', 'DENY');
  reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  reply.header('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  if (request.protocol === 'https') reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  return payload;
});

app.decorateRequest('actor', null);
app.removeContentTypeParser('application/json');
app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, raw, done) => {
  const rawBody = raw.toString();
  (request as FastifyRequest & { rawBody?: string }).rawBody = rawBody;
  try { done(null, JSON.parse(rawBody)); } catch (error) { done(error as Error, undefined); }
});
app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (request, raw, done) => {
  const rawBody = raw.toString();
  (request as FastifyRequest & { rawBody?: string }).rawBody = rawBody;
  done(null, Object.fromEntries(new URLSearchParams(rawBody).entries()));
});

const healthHandler = async () => ({ status: 'ok', api: 'alive' });
app.get('/health', healthHandler);
app.get('/api/health', healthHandler);

const readyHandler = async (_request: FastifyRequest, reply: FastifyReply) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const realtime = realtimeGateway.isBusConnected() ? 'connected' : 'disconnected';
    if (realtime !== 'connected') return reply.code(503).send({ status: 'not_ready', database: 'connected', realtime });
    return { status: 'ready', database: 'connected', realtime };
  } catch {
    return reply.code(503).send({ status: 'not_ready', database: 'unavailable' });
  }
};
app.get('/ready', readyHandler);
app.get('/api/ready', readyHandler);

const configuredAppOrigin = (() => {
  const configured = (process.env.PUBLIC_SITE_URL ?? process.env.APP_ORIGIN ?? '').trim();
  if (!configured) return '';
  try {
    const parsed = new URL(configured);
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.origin !== configured) return '';
    return parsed.origin;
  } catch { return ''; }
})();
const allowedWebOrigins = new Set(configuredAppOrigin ? [configuredAppOrigin] : []);

const seoIndexingEnabled = () => isSeoIndexingEnabled(process.env.SEO_INDEXING);

function seoRequestOrigin(request: FastifyRequest): string {
  if (configuredAppOrigin) return configuredAppOrigin;
  const host = request.hostname;
  if (!host || /[\\s/\\\\]/.test(host)) return '';
  return request.protocol + '://' + host;
}

app.get('/robots.txt', async (request, reply) => {
  const origin = seoRequestOrigin(request);
  reply.header('Cache-Control', 'public, max-age=300');
  const robots = seoIndexingEnabled() ? buildRobotsTxt(origin, request.hostname) : buildRobotsTxt('', request.hostname);
  return reply.type('text/plain; charset=utf-8').send(robots);
});

app.get('/sitemap.xml', async (request, reply) => {
  const origin = seoRequestOrigin(request);
  if (!seoIndexingEnabled() || !isIndexableSeoOrigin(origin, request.hostname)) {
    reply.header('Cache-Control', 'public, max-age=300');
    return reply.type('application/xml; charset=utf-8').send(buildSitemapXml([]));
  }
  const sections = await prisma.publicLandingSection.findMany({
    where: { section: { in: [...LANDING_SECTIONS] } },
    select: { section: true, content: true, updatedAt: true },
  });
  const bySection = new Map(sections.map(section => [section.section, section]));
  const latest = sections.reduce<Date | null>((value, section) =>
    !value || section.updatedAt > value ? section.updatedAt : value, null);
  const entries: Array<{ loc: string; lastmod?: Date }> = [
    { loc: origin + '/', ...(latest ? { lastmod: latest } : {}) },
    { loc: origin + '/neighborhood', ...(latest ? { lastmod: latest } : {}) },
    { loc: origin + '/documents', ...(bySection.get('documents')?.updatedAt ? { lastmod: bySection.get('documents')!.updatedAt } : {}) },
    { loc: origin + '/privacy' },
  ];
  const documentSection = bySection.get('documents');
  const documentContent = documentSection?.content as { items?: unknown[] } | unknown[] | null;
  const publicItems = Array.isArray(documentContent)
    ? documentContent
    : documentContent && typeof documentContent === 'object' && Array.isArray(documentContent.items)
      ? documentContent.items : [];
  for (const value of publicItems) {
    if (!value || typeof value !== 'object') continue;
    const document = value as Record<string, unknown>;
    if (document.isPublic !== true || document.published === false || document.status === 'DRAFT') continue;
    const candidate = typeof document.url === 'string' ? document.url : typeof document.path === 'string' ? document.path : '';
    try {
      const url = new URL(candidate, origin);
      if (url.protocol !== 'https:' || url.origin !== new URL(origin).origin ||
        url.username || url.password ||
        /^\/(api|cabinet|admin|login|register|chat|private|profile|auth)(\/|$)/i.test(url.pathname)) continue;
      const lastmod = typeof document.updatedAt === 'string' || typeof document.updatedAt === 'number'
        ? new Date(document.updatedAt) : documentSection?.updatedAt;
      entries.push({ loc: url.toString(), ...(lastmod && !Number.isNaN(lastmod.getTime()) ? { lastmod } : {}) });
    } catch { /* Invalid or non-public document URLs are deliberately omitted. */ }
  }
  reply.header('Cache-Control', 'public, max-age=300');
  return reply.type('application/xml; charset=utf-8').send(buildSitemapXml(entries));
});

app.get('/api/public/seo', async (request, reply) => {
  const origin = seoRequestOrigin(request);
  const profile = await prisma.consentOperatorProfile.findFirst({
    where: { operatorKind: 'SPK', status: 'ACTIVE' },
    select: { legalName: true, contact: true, responsible: true, responsibleBasis: true, inn: true, ogrn: true, address: true, policyVersion: true, policyUrl: true },
  });
  const approvedProfile = isCompletePdnOperatorProfile(profile) ? profile : null;
  const latitudeRaw = process.env.SPK_LAT?.trim() ?? '';
  const longitudeRaw = process.env.SPK_LON?.trim() ?? '';
  const latitude = Number(latitudeRaw);
  const longitude = Number(longitudeRaw);
  const hasCoordinates = latitudeRaw !== '' && longitudeRaw !== '' && Number.isFinite(latitude) && Number.isFinite(longitude) &&
    latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
  reply.header('Cache-Control', 'public, max-age=300');
  return {
    origin,
    indexable: seoIndexingEnabled() && isIndexableSeoOrigin(origin, request.hostname),
    verificationCode: process.env.YANDEX_VERIFICATION_CODE?.trim() || null,
    metrikaId: process.env.YANDEX_METRIKA_ID?.trim() || null,
    organization: {
      name: 'Сельскохозяйственный потребительский кооператив «ХОРОШОВО-1»',
      region: 'Московская область',
      locality: 'село Нижнее Хорошово',
      ...(hasCoordinates ? { latitude, longitude } : {}),
      ...(approvedProfile ? { publicContact: approvedProfile.contact } : {}),
    },
  };
});

app.addHook('onRequest', async (request, reply) => {
  const origin = request.headers.origin;
  let normalizedOrigin = '';
  try { if (origin) normalizedOrigin = new URL(origin).origin; } catch { normalizedOrigin = ''; }
  if (normalizedOrigin && allowedWebOrigins.has(normalizedOrigin)) {
    reply.header('Access-Control-Allow-Origin', normalizedOrigin);
    reply.header('Access-Control-Allow-Credentials', 'true');
    reply.header('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    reply.header('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Requested-With,Idempotency-Key,MCP-Protocol-Version,MCP-Session-Id,Last-Event-ID');
    reply.header('Vary', 'Origin');
  }
  if (request.method === 'OPTIONS') {
    reply.code(normalizedOrigin && allowedWebOrigins.has(normalizedOrigin) ? 204 : 403).send();
    return;
  }
});

app.addHook('preHandler', async (request, reply) => {
  const requestPath = request.url.split('?')[0] ?? '';
  // MCP has its own mandatory bearer-token authentication and must not require a portal cookie.
  if (requestPath === '/api/mcp') return;
  if (isPublicRoute(request.method, requestPath)) {
    if (request.method === 'POST' && requestPath === '/api/auth/logout') request.actor = await tryAuthenticateSession(prisma, request);
    return;
  }
  try {
    const authenticatedActor = await authenticateSession(prisma, request);
    request.actor = authenticatedActor;
    refreshSessionCookie(reply, request, authenticatedActor);
  } catch (error) {
    if (!isExpectedSessionRejection(error)) {
      // Do not misreport database or infrastructure failures as an expired user session.
      request.log.error({ err: error, requestId: request.id }, 'Session authentication is temporarily unavailable');
      return reply.code(503).send({ error: 'AUTHENTICATION_UNAVAILABLE' });
    }
    request.log.warn({ err: error }, 'Session authentication rejected');
    try {
      await sendExternalNotification({ event: 'security.incident', entityId: request.id, summary: 'Отклонена попытка доступа с недействительной или отсутствующей сессией.' });
    } catch (notificationError) {
      request.log.warn({ err: notificationError }, 'Could not send session security notification');
    }
    const hasSessionCookie = (request.headers.cookie ?? '').split(';').some((part) => part.trim().startsWith('spk_session='));
    const isInitialSessionProbeWithoutCookie = requestPath === '/api/auth/me' && !hasSessionCookie;
    return reply.code(401).send({ error: isInitialSessionProbeWithoutCookie ? 'UNAUTHENTICATED' : 'SESSION_EXPIRED' });
  }
});


const realtimeGateway = createRealtimeWebSocketGateway({ app, prisma, allowedOrigin: configuredAppOrigin, databaseUrl: process.env.DATABASE_URL ?? '' });
app.addHook('onResponse', async (request, reply) => {
  const actor = request.actor;
  if (!actor || !['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) || reply.statusCode < 200 || reply.statusCode >= 400) return;
  const pathname = request.url.split('?')[0] ?? '';
  if (pathname === '/api/auth/logout') {
    await realtimeGateway.closeUser(actor.userId);
    return;
  }
  const collection = realtimeCollectionForMutation(request.method, pathname);
  if (collection.startsWith('private-chat:') || collection === 'private-chat-list') {
    const recipients = new Set<string>([actor.userId]);
    const conversationId = collection.startsWith('private-chat:') ? collection.slice('private-chat:'.length) : '';
    if (conversationId) {
      const members = await prisma.privateConversationMember.findMany({
        where: { conversationId },
        select: { userId: true },
      }).catch(() => []);
      for (const member of members) recipients.add(member.userId);
      const removedUserId = (request.params as { userId?: unknown } | undefined)?.userId;
      if (typeof removedUserId === 'string') recipients.add(removedUserId);
    } else if (pathname === '/api/private-chats' && request.body && typeof request.body === 'object') {
      const userIds = (request.body as { userIds?: unknown }).userIds;
      if (Array.isArray(userIds)) for (const userId of userIds) if (typeof userId === 'string') recipients.add(userId);
    }
    await realtimeGateway.publish(collection, recipients);
    if (collection.startsWith('private-chat:')) await realtimeGateway.publish('private-chat-list', recipients);
    return;
  }
  await realtimeGateway.publish(collection);
});

const IDEMPOTENT_MUTATION_PATHS = [
  /^\/api\/role-appointments\/mine$/,
  /^\/api\/admin\/role-appointments$/,
  /^\/api\/admin\/role-appointments\/[^/]+\/(?:approve|reject|revoke)$/,
  /^\/api\/privacy\/staff-acknowledgements$/,
  /^\/api\/privacy\/own-data-consent$/,
  /^\/api\/privacy\/own-data-consent\/withdraw$/,
  /^\/api\/privacy\/consents$/,
  /^\/api\/privacy\/consents\/[^/]+\/withdraw$/,
  /^\/api\/admin\/privacy\/consents\/purposes$/,
  /^\/api\/admin\/privacy\/consents\/purposes\/[^/]+\/activate$/,
  /^\/api\/documents\/upload$/,
] as const;
registerIdempotencyHooks(app, prisma, IDEMPOTENT_MUTATION_PATHS);

function safePublicHttpsUrl(raw: string | undefined): string { try { const url = new URL(raw ?? ''); return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : ''; } catch { return ''; } }
function actor(request: FastifyRequest) {
  if (!request.actor) throw new Error('UNAUTHENTICATED');
  return request.actor;
}
function body<T>(request: FastifyRequest): T {
  if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body)) throw new Error('INVALID_REQUEST_BODY');
  return request.body as T;
}
function dateValue(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const result = new Date(value);
  if (Number.isNaN(result.getTime())) throw new Error('INVALID_DATE');
  return result;
}

function dateStartOfDay(value: string | undefined): Date | undefined {
  const result = dateValue(value);
  if (!result || !value) return result;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value) && result.toISOString().slice(0, 10) !== value) throw new Error('INVALID_DATE');
  return result;
}
function dateEndOfDay(value: string | undefined): Date | undefined {
  const result = dateValue(value);
  if (!result || !value) return result;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    if (result.toISOString().slice(0, 10) !== value) throw new Error('INVALID_DATE');
    result.setUTCHours(23, 59, 59, 999);
  }
  return result;
}

app.get('/api/auth/captcha', async (request, reply) => {
  try { return { ...createCaptcha(request.ip), ...getCaptchaPublicConfig() }; }
  catch { return reply.code(503).send({ error: 'CAPTCHA_CONFIGURATION_INVALID' }); }
});

app.post('/api/auth/register', async (request, reply) => {
  const input = body<{ fullName?: string; plotNumber?: string; membershipStatus?: string; plotRelation?: string; phone?: string; email?: string; password?: string; requestedRole?: string; consentAccepted?: boolean; captcha?: { token?: string; answer?: string; response?: string } }>(request);
  try {
    if (input.consentAccepted !== true) return reply.code(422).send({ error: 'PDN_CONSENT_REQUIRED', message: 'Для регистрации необходимо согласие на обработку персональных данных.' });
    try { if (!await verifyCaptcha(input.captcha ?? {}, request.ip)) return reply.code(400).send({ error: 'CAPTCHA_INVALID' }); }
    catch { return reply.code(503).send({ error: 'CAPTCHA_CONFIGURATION_INVALID' }); }
    return await createRegistration(prisma, input, request.ip);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'REGISTRATION_FAILED';
    // Do not expose whether a declared plot number or contact is already present in the registry.
    return reply.code(400).send({ error: publicRegistrationErrorCode(message) });
  }
});

app.post('/api/auth/verify-contact', async (request, reply) => {
  try { return await verifyRegistrationContact(prisma, body<{ requestId?: string; channel?: 'email'|'phone'; code?: string }>(request), request.ip); }
  catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : 'VERIFICATION_FAILED' }); }
});

app.get('/api/admin/registration-requests', async (request, reply) => {
  const current = actor(request);
  if (!isPlatformAdmin(current.roles)) return reply.code(403).send({ error: 'ADMIN_REQUIRED' });
  try { return await listRegistrationRequests(prisma, current); } catch { return reply.code(403).send({ error: 'FORBIDDEN' }); }
});
app.post('/api/admin/registration-requests/:requestId/:decision', async (request, reply) => {
  const current = actor(request);
  if (!isPlatformAdmin(current.roles)) return reply.code(403).send({ error: 'ADMIN_REQUIRED' });
  const { requestId, decision } = request.params as { requestId: string; decision: string };
  if (decision !== 'approve' && decision !== 'reject') return reply.code(400).send({ error: 'INVALID_REGISTRATION_DECISION' });
  try { return await decideRegistration(prisma, current, requestId, decision, request.ip); }
  catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : 'REGISTRATION_DECISION_FAILED' }); }
});


const APPOINTMENT_ROLES = new Set<RoleCode>(['ADMIN', 'CHAIRMAN', 'BOARD', 'ACCOUNTANT', 'AUDITOR']);
const STAFF_ACKNOWLEDGEMENT_VERSIONS = { PDN_POLICY: '2026-12-v1', CONFIDENTIALITY: '2026-12-v1' } as const;


const SELF_SERVICE_APPOINTMENT_ROLES = new Set<RoleCode>(['CHAIRMAN', 'BOARD', 'ACCOUNTANT', 'AUDITOR']);
async function canAccessStaffPrivacy(userId: string, roles: readonly RoleCode[]) {
  if (roles.some(role => APPOINTMENT_ROLES.has(role))) return true;
  return Boolean(await prisma.roleAppointment.findFirst({
    where: { userId, status: { in: ['PENDING', 'AWAITING_CONFIRMATION'] }, role: { in: [...SELF_SERVICE_APPOINTMENT_ROLES] } },
    select: { id: true },
  }));
}
app.get('/api/role-appointments/mine', async (request) => {
  const current = actor(request);
  return prisma.roleAppointment.findMany({
    where: { userId: current.userId }, orderBy: { submittedAt: 'desc' },
    select: { id: true, role: true, status: true, basisDocument: true, protocolDate: true, validFrom: true, validTo: true, submittedAt: true, reviewNote: true },
  });
});
app.post('/api/role-appointments/mine', async (request, reply) => {
  const current = actor(request);
  const input = body<{ role?: RoleCode; basisDocument?: string; protocolDate?: string; validFrom?: string; validTo?: string }>(request);
  const role = input.role;
  const basisDocument = typeof input.basisDocument === 'string' ? input.basisDocument.trim() : '';
  const protocolDate = dateStartOfDay(input.protocolDate);
  const validFrom = dateStartOfDay(input.validFrom);
  const validTo = dateEndOfDay(input.validTo);
  if (!role || !SELF_SERVICE_APPOINTMENT_ROLES.has(role) || basisDocument.length < 3 || basisDocument.length > 500 ||
      !protocolDate || !validFrom || !validTo || validTo < validFrom || protocolDate > validFrom || protocolDate > new Date()) {
    return reply.code(400).send({ error: 'INVALID_ROLE_APPOINTMENT_INPUT' });
  }
  let row;
  try {
    row = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(817237, hashtext(${current.userId + ':' + role}))`;
      const pending = await tx.roleAppointment.findFirst({ where: { userId: current.userId, role, status: { in: ['PENDING', 'AWAITING_CONFIRMATION'] } }, select: { id: true } });
      if (pending) return null;
      const created = await tx.roleAppointment.create({ data: {
        id: randomUUID(), userId: current.userId, role, basisDocument, protocolDate, validFrom, validTo,
      } });
      await appendAuditLog(tx, { actorId: current.userId, action: 'ROLE_APPOINTMENT_SELF_SUBMITTED', entity: 'RoleAppointment', entityId: created.id,
        meta: { role, basisDocument, protocolDate: protocolDate.toISOString(), validFrom: validFrom.toISOString(), validTo: validTo.toISOString() }, ip: request.ip });
      return created;
    });
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    if (code === 'P2002' || code === 'P2004') return reply.code(409).send({ error: 'ROLE_APPOINTMENT_ALREADY_PENDING' });
    throw error;
  }
  if (!row) return reply.code(409).send({ error: 'ROLE_APPOINTMENT_ALREADY_PENDING' });
  await sendExternalNotification({ event: 'registration.submitted', entityId: row.id, summary: 'Поступила заявка на должностное полномочие; требуется проверка документов и компетенции органа.' });
  return reply.code(201).send(row);
});

app.get('/api/privacy/staff-acknowledgements', async (request, reply) => {
  const current = actor(request);
  if (!await canAccessStaffPrivacy(current.userId, current.roles)) return reply.code(403).send({ error: 'STAFF_PRIVACY_ACCESS_REQUIRED' });
  return prisma.staffAcknowledgement.findMany({
    where: { userId: current.userId },
    orderBy: { acceptedAt: 'desc' },
    select: { type: true, version: true, acceptedAt: true, source: true },
  });
});
app.post('/api/privacy/staff-acknowledgements', async (request, reply) => {
  const current = actor(request);
  if (!await canAccessStaffPrivacy(current.userId, current.roles)) return reply.code(403).send({ error: 'STAFF_PRIVACY_ACCESS_REQUIRED' });
  const input = body<{ type?: string; accepted?: boolean }>(request);
  if (input.accepted !== true || (input.type !== 'PDN_POLICY' && input.type !== 'CONFIDENTIALITY')) {
    return reply.code(422).send({ error: 'STAFF_ACKNOWLEDGEMENT_REQUIRED' });
  }
  const type = input.type;
  const version = STAFF_ACKNOWLEDGEMENT_VERSIONS[type];
  let row;
  try {
    row = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(817235, hashtext(${current.userId + ':staff-acknowledgements'}))`;
    const existing = await tx.staffAcknowledgement.findUnique({
      where: { userId_type_version: { userId: current.userId, type, version } },
      select: { type: true, version: true, acceptedAt: true, source: true },
    });
    if (existing) return existing;
    const accepted = await tx.staffAcknowledgement.create({
      data: { id: randomUUID(), userId: current.userId, type, version, source: 'personal_cabinet', ip: request.ip },
      select: { type: true, version: true, acceptedAt: true, source: true },
    });
    await appendAuditLog(tx, { actorId: current.userId, action: 'STAFF_ACKNOWLEDGEMENT_ACCEPTED', entity: 'StaffAcknowledgement', entityId: current.userId,
      meta: { type, version }, ip: request.ip });
    const allAccepted = await tx.staffAcknowledgement.findMany({
      where: { userId: current.userId, OR: [
        { type: 'PDN_POLICY', version: STAFF_ACKNOWLEDGEMENT_VERSIONS.PDN_POLICY },
        { type: 'CONFIDENTIALITY', version: STAFF_ACKNOWLEDGEMENT_VERSIONS.CONFIDENTIALITY },
      ] },
      select: { type: true },
    });
    const acceptedTypes = new Set(allAccepted.map(item => item.type));
    if (acceptedTypes.has('PDN_POLICY') && acceptedTypes.has('CONFIDENTIALITY')) {
      const now = new Date();
      const appointments = await tx.roleAppointment.findMany({
        where: { userId: current.userId, status: 'AWAITING_CONFIRMATION', validFrom: { lte: now }, validTo: { gte: now } },
        select: { id: true, role: true, validFrom: true, validTo: true, reviewedById: true },
        orderBy: [{ role: 'asc' }, { submittedAt: 'asc' }],
      });
      for (const appointment of appointments) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(817234, hashtext(${appointment.role}))`;
        if (appointment.role === 'CHAIRMAN') {
          const conflict = await tx.roleAppointment.findFirst({ where: {
            role: 'CHAIRMAN', status: 'APPROVED', userId: { not: current.userId },
            validFrom: { lte: appointment.validTo }, validTo: { gte: appointment.validFrom },
          }, select: { id: true } });
          if (conflict) throw new Error('ROLE_APPOINTMENT_CONFLICT');
        }
        if (appointment.role === 'ADMIN') {
          const previous = await tx.roleAppointment.findMany({ where: {
            role: 'ADMIN', status: 'APPROVED', userId: { not: current.userId },
            validFrom: { lte: appointment.validTo }, validTo: { gte: appointment.validFrom },
          }, select: { id: true, userId: true } });
          if (previous.length) {
            await tx.roleAppointment.updateMany({ where: { id: { in: previous.map(item => item.id) } }, data: {
              status: 'REVOKED', reviewedAt: now, reviewedById: appointment.reviewedById,
              reviewNote: 'Передача полномочий по решению Общего собрания вступила в силу после личного подтверждения назначенного лица.',
            } });
            for (const prior of previous) {
              await appendAuditLog(tx, { actorId: current.userId, action: 'ADMIN_ROLE_APPOINTMENT_REVOKED', entity: 'RoleAppointment', entityId: prior.id,
                meta: { transferredToAppointmentId: appointment.id, decisionReviewerId: appointment.reviewedById, reason: 'GENERAL_ASSEMBLY_DECISION' }, ip: request.ip });
            }
            for (const previousUserId of [...new Set(previous.map(item => item.userId))]) {
              const fallback = await tx.userRole.findFirst({ where: { userId: previousUserId, role: { not: 'ADMIN' } }, orderBy: { assignedAt: 'asc' }, select: { role: true } });
              await tx.user.update({ where: { id: previousUserId }, data: { activeRole: fallback?.role ?? 'USER_NON_MEMBER' } });
            }
          }
        }
        await tx.roleAppointment.update({ where: { id: appointment.id }, data: { status: 'APPROVED' } });
        if (appointment.role !== 'ADMIN') {
          await tx.userRole.upsert({
            where: { userId_role: { userId: current.userId, role: appointment.role } },
            create: { userId: current.userId, role: appointment.role },
            update: {},
          });
        }
        await appendAuditLog(tx, { actorId: current.userId, action: 'ROLE_APPOINTMENT_ACTIVATED', entity: 'RoleAppointment', entityId: appointment.id,
          meta: { role: appointment.role, activationReason: 'CURRENT_STAFF_ACKNOWLEDGEMENTS', decisionReviewerId: appointment.reviewedById }, ip: request.ip });
      }
      const selected = appointments[0];
      if (selected) await tx.user.update({ where: { id: current.userId }, data: { activeRole: selected.role } });
    }
    return accepted;
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'ROLE_APPOINTMENT_CONFLICT') return reply.code(409).send({ error: 'ROLE_APPOINTMENT_CONFLICT' });
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    if (code === 'P2002' || code === 'P2004') return reply.code(409).send({ error: 'ROLE_APPOINTMENT_CONFLICT' });
    throw error;
  }
  return reply.code(200).send(row);
});

type PdnOperatorProfileFields = {
  legalName: string; inn: string; ogrn: string; address: string; contact: string;
  responsible: string; responsibleBasis: string; policyVersion: string; policyUrl: string;
};
function isCompletePdnOperatorProfile(profile: PdnOperatorProfileFields | null | undefined): boolean {
  if (!profile) return false;
  return Boolean(
    profile.legalName.trim() &&
    /^(?:\d{10}|\d{12})$/.test(profile.inn) &&
    /^(?:\d{13}|\d{15})$/.test(profile.ogrn) &&
    profile.address.trim() && profile.contact.trim() &&
    profile.responsible.trim() && profile.responsibleBasis.trim() &&
    profile.policyVersion.trim() && profile.policyUrl.trim() &&
    !/не указан|не назначен|уточнить|требует документального подтверждения|не предоставлен/i.test(profile.responsible) &&
    !/требует документального подтверждения|не предоставлен/i.test(profile.responsibleBasis)
  );
}
const OWN_DATA_CONSENT_VERSION = '2026-12-v1';
async function getActiveSpkPdnConfiguration() {
  const [profile, purposeRows] = await Promise.all([
    prisma.consentOperatorProfile.findFirst({ where: { operatorKind: 'SPK', status: 'ACTIVE' } }),
    prisma.consentPurpose.findMany({ where: { operatorKind: 'SPK', status: 'ACTIVE' }, orderBy: [{ title: 'asc' }, { version: 'desc' }] }),
  ]);
  const unique = (values: string[]) => [...new Set(values.map(value => value.trim()).filter(Boolean))].join('; ');
  const completePurposes = purposeRows.filter(item =>
    item.approvedAt !== null && item.title.trim() && item.purpose.trim() && item.dataCategories.length > 0 &&
    item.operations.length > 0 && item.processingMethods.length > 0 && item.legalBasis.trim() &&
    item.recipients.trim() && item.retention.trim() && item.consentTerm.trim() &&
    item.withdrawalMethod.trim() && item.consentText.trim()
  );
  const configured = isCompletePdnOperatorProfile(profile) && completePurposes.length > 0;
  const operator = profile ? {
    name: profile.legalName,
    inn: profile.inn,
    ogrn: profile.ogrn,
    address: profile.address,
    contact: profile.contact,
    responsible: profile.responsible,
    retention: unique(completePurposes.map(item => item.retention)),
    processors: unique(completePurposes.map(item => item.recipients)),
    dataCategories: unique(completePurposes.flatMap(item => item.dataCategories)),
    operations: unique(completePurposes.flatMap(item => item.operations)),
    policyVersion: profile.policyVersion,
    policyUrl: profile.policyUrl,
  } : null;
  return {
    configured,
    operator: configured ? operator : null,
    purposes: configured ? completePurposes.map(item => ({ code: item.code, label: item.title })) : [],
    purposeDefinitions: configured ? completePurposes : [],
  };
}
app.get('/api/privacy/own-data-consent', async (request, reply) => {
  const current = actor(request);
  if (!await canAccessStaffPrivacy(current.userId, current.roles)) return reply.code(403).send({ error: 'STAFF_PRIVACY_ACCESS_REQUIRED' });
  const [configuration, records] = await Promise.all([
    getActiveSpkPdnConfiguration(),
    prisma.officialPersonalDataConsent.findMany({
      where: { userId: current.userId }, orderBy: { acceptedAt: 'desc' }, take: 20,
      select: { id: true, version: true, purposes: true, subjectName: true, operatorSnapshot: true, acceptedAt: true, withdrawnAt: true, source: true },
    }),
  ]);
  return { ...configuration, version: OWN_DATA_CONSENT_VERSION, records };
});
app.post('/api/privacy/own-data-consent', async (request, reply) => {
  const current = actor(request);
  if (!await canAccessStaffPrivacy(current.userId, current.roles)) return reply.code(403).send({ error: 'STAFF_PRIVACY_ACCESS_REQUIRED' });
  const configuration = await getActiveSpkPdnConfiguration();
  if (!configuration.configured || !configuration.operator) return reply.code(503).send({ error: 'PDN_OPERATOR_NOT_CONFIGURED' });
  const input = body<{ accepted?: boolean; purposes?: string[] }>(request);
  const purposes = Array.isArray(input.purposes) ? [...new Set(input.purposes)] : [];
  const allowedPurposes = new Set(configuration.purposes.map(item => item.code));
  if (input.accepted !== true || purposes.length === 0 || purposes.some(value => !allowedPurposes.has(value))) {
    return reply.code(422).send({ error: 'OWN_DATA_CONSENT_INVALID' });
  }
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(817236, hashtext(${current.userId}))`;
    const subject = await tx.user.findUnique({ where: { id: current.userId }, select: { fullName: true } });
    if (!subject?.fullName?.trim()) return { error: 'PDN_SUBJECT_NAME_REQUIRED' as const };
    const active = await tx.officialPersonalDataConsent.findFirst({
      where: { userId: current.userId, version: OWN_DATA_CONSENT_VERSION, withdrawnAt: null },
      orderBy: { acceptedAt: 'desc' },
    });
    if (active) return { active };
    const row = await tx.officialPersonalDataConsent.create({ data: {
      id: randomUUID(), userId: current.userId, version: OWN_DATA_CONSENT_VERSION, purposes, subjectName: subject.fullName,
      operatorSnapshot: { ...configuration.operator, purposeDefinitions: configuration.purposeDefinitions.map(item => ({ code: item.code, version: item.version, title: item.title, purpose: item.purpose, dataCategories: item.dataCategories, operations: item.operations, processingMethods: item.processingMethods, legalBasis: item.legalBasis, recipients: item.recipients, retention: item.retention, consentTerm: item.consentTerm, withdrawalMethod: item.withdrawalMethod, consentText: item.consentText })) } as never,
      source: 'personal_cabinet', ip: request.ip,
    }, select: { id: true, version: true, purposes: true, subjectName: true, operatorSnapshot: true, acceptedAt: true, withdrawnAt: true, source: true } });
    await appendAuditLog(tx, { actorId: current.userId, action: 'OFFICIAL_PDN_CONSENT_ACCEPTED', entity: 'OfficialPersonalDataConsent', entityId: row.id,
      meta: { version: row.version, purposes: row.purposes }, ip: request.ip });
    return { row };
  });
  if ('error' in result) return reply.code(409).send({ error: result.error });
  if ('active' in result) return result.active;
  return reply.code(201).send(result.row);
});
app.post('/api/privacy/own-data-consent/withdraw', async (request, reply) => {
  const current = actor(request);
  if (!await canAccessStaffPrivacy(current.userId, current.roles)) return reply.code(403).send({ error: 'STAFF_PRIVACY_ACCESS_REQUIRED' });
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(817236, hashtext(${current.userId}))`;
    const active = await tx.officialPersonalDataConsent.findFirst({
      where: { userId: current.userId, withdrawnAt: null }, orderBy: { acceptedAt: 'desc' },
    });
    if (!active) return null;
    const row = await tx.officialPersonalDataConsent.update({ where: { id: active.id }, data: { withdrawnAt: new Date() },
      select: { id: true, version: true, purposes: true, subjectName: true, operatorSnapshot: true, acceptedAt: true, withdrawnAt: true, source: true } });
    await appendAuditLog(tx, { actorId: current.userId, action: 'OFFICIAL_PDN_CONSENT_WITHDRAWN', entity: 'OfficialPersonalDataConsent', entityId: row.id,
      meta: { version: row.version, purposes: row.purposes }, ip: request.ip });
    return row;
  });
  if (!result) return reply.code(404).send({ error: 'ACTIVE_OWN_DATA_CONSENT_NOT_FOUND' });
  return result;
});

app.get('/api/admin/role-appointments', async (request, reply) => {
  if (!requireAdminRole(request, reply)) return;
  const rows = await prisma.roleAppointment.findMany({
    include: { user: { select: { id: true, fullName: true, phone: true } }, reviewedBy: { select: { fullName: true } } },
    orderBy: [{ status: 'asc' }, { submittedAt: 'desc' }], take: 500,
  });
  return rows;
});
app.post('/api/admin/role-appointments', async (request, reply) => {
  if (!requireAdminRole(request, reply)) return;
  const input = body<{ userId?: string; role?: RoleCode; basisDocument?: string; protocolDate?: string; validFrom?: string; validTo?: string }>(request);
  const role = input.role;
  const basisDocument = typeof input.basisDocument === 'string' ? input.basisDocument.trim() : '';
  const protocolDate = dateValue(input.protocolDate);
  const validFrom = dateValue(input.validFrom);
  const validTo = dateEndOfDay(input.validTo);
  if (!input.userId || !role || !APPOINTMENT_ROLES.has(role) || basisDocument.length < 3 || basisDocument.length > 500 ||
      !protocolDate || !validFrom || !validTo || validTo < validFrom || protocolDate > validFrom) {
    return reply.code(400).send({ error: 'INVALID_ROLE_APPOINTMENT_INPUT' });
  }
  let result;
  try {
    result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(817237, hashtext(${input.userId! + ':' + role}))`;
    const target = await tx.user.findUnique({ where: { id: input.userId! }, select: { id: true } });
    if (!target) return { error: 'USER_NOT_FOUND' as const };
    const pending = await tx.roleAppointment.findFirst({ where: { userId: input.userId!, role, status: { in: ['PENDING', 'AWAITING_CONFIRMATION'] } }, select: { id: true } });
    if (pending) return { error: 'ROLE_APPOINTMENT_ALREADY_PENDING' as const };
    const row = await tx.roleAppointment.create({ data: {
      id: randomUUID(), userId: input.userId!, role, basisDocument, protocolDate, validFrom, validTo,
    } });
    await appendAuditLog(tx, { actorId: actor(request).userId, action: 'ROLE_APPOINTMENT_SUBMITTED', entity: 'RoleAppointment', entityId: row.id,
      meta: { userId: input.userId, role, basisDocument, protocolDate: protocolDate.toISOString(), validFrom: validFrom.toISOString(), validTo: validTo.toISOString() }, ip: request.ip });
    return { row };
    });
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    if (code === 'P2002' || code === 'P2004') return reply.code(409).send({ error: 'ROLE_APPOINTMENT_ALREADY_PENDING' });
    throw error;
  }
  if ('error' in result) return reply.code(result.error === 'USER_NOT_FOUND' ? 404 : 409).send({ error: result.error });
  return reply.code(201).send(result.row);
});
app.post('/api/admin/role-appointments/:appointmentId/:decision', async (request, reply) => {
  if (!requireAdminRole(request, reply)) return;
  const { appointmentId, decision } = request.params as { appointmentId: string; decision: string };
  const input = body<{ note?: string; evidenceType?: 'ORIGINAL' | 'CERTIFIED_COPY'; evidenceChecked?: boolean }>(request);
  const rawIdempotencyKey = request.headers['idempotency-key'];
  const idempotencyKey = typeof rawIdempotencyKey === 'string' ? rawIdempotencyKey.trim() : '';
  if (rawIdempotencyKey !== undefined && (typeof rawIdempotencyKey !== 'string' || idempotencyKey.length < 8 || idempotencyKey.length > 128)) {
    return reply.code(400).send({ error: 'INVALID_IDEMPOTENCY_KEY' });
  }
  const idempotencyScope = `POST /api/admin/role-appointments/${appointmentId}/${decision}`;
  const idempotencyActorId = actor(request).userId;
  const idempotencyRequestHash = createHash('sha256').update(JSON.stringify(request.body ?? null)).digest('hex');
  if (decision !== 'approve' && decision !== 'reject' && decision !== 'revoke') return reply.code(400).send({ error: 'INVALID_ROLE_APPOINTMENT_DECISION' });
  if (decision === 'reject' && (typeof input.note !== 'string' || input.note.trim().length < 3)) return reply.code(400).send({ error: 'REJECTION_REASON_REQUIRED' });
  if (decision === 'approve' && (input.evidenceChecked !== true || !['ORIGINAL', 'CERTIFIED_COPY'].includes(input.evidenceType ?? ''))) {
    return reply.code(400).send({ error: 'ROLE_EVIDENCE_VERIFICATION_REQUIRED' });
  }
  let result;
  try {
    result = await prisma.$transaction(async tx => {
    if (idempotencyKey) {
      const prior = await tx.idempotencyRecord.findUnique({ where: { actorId_scope_key: { actorId: idempotencyActorId, scope: idempotencyScope, key: idempotencyKey } } });
      if (!prior || prior.requestHash !== idempotencyRequestHash) return { error: 'IDEMPOTENCY_KEY_CONFLICT' as const };
      if (prior.status === 'COMPLETED') return { replay: prior.responseBody, statusCode: prior.statusCode ?? 200 };
    }
    const initial = await tx.roleAppointment.findUnique({ where: { id: appointmentId }, select: { role: true } });
    if (!initial) return { error: 'ROLE_APPOINTMENT_NOT_FOUND' as const };
    // Acquire the role lock before the row lock, matching the activation path's lock order.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(817234, hashtext(${initial.role}))`;
    const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "RoleAppointment" WHERE "id" = ${appointmentId} FOR UPDATE`;
    if (!locked.length) return { error: 'ROLE_APPOINTMENT_NOT_FOUND' as const };
    const row = await tx.roleAppointment.findUnique({ where: { id: appointmentId } });
    if (!row) return { error: 'ROLE_APPOINTMENT_NOT_FOUND' as const };
    if (row.status !== 'PENDING' && !(decision === 'revoke' && row.status === 'APPROVED')) return { error: 'ROLE_APPOINTMENT_NOT_PENDING' as const };
    if (decision === 'revoke' && row.role === 'ADMIN') return { error: 'ADMIN_TRANSFER_REQUIRED' as const };
    if (decision === 'approve' && row.userId === actor(request).userId) return { error: 'SELF_APPROVAL_FORBIDDEN' as const };
    if (decision === 'approve' && (row.validFrom > new Date() || row.validTo < new Date())) return { error: 'ROLE_TERM_NOT_CURRENT' as const };
    if (decision === 'revoke' && row.role === 'ADMIN') return { error: 'ADMIN_TRANSFER_REQUIRED' as const };
    if (decision === 'approve' && row.role === 'CHAIRMAN') {
      const conflict = await tx.roleAppointment.findFirst({ where: {
        role: 'CHAIRMAN', status: 'APPROVED', userId: { not: row.userId },
        validFrom: { lte: row.validTo }, validTo: { gte: row.validFrom },
      }, select: { id: true } });
      if (conflict) return { error: 'CHAIRMAN_TERM_OVERLAP' as const };
    }
    const acknowledgements = decision === 'approve' ? await tx.staffAcknowledgement.findMany({
      where: { userId: row.userId, OR: [
        { type: 'PDN_POLICY', version: STAFF_ACKNOWLEDGEMENT_VERSIONS.PDN_POLICY },
        { type: 'CONFIDENTIALITY', version: STAFF_ACKNOWLEDGEMENT_VERSIONS.CONFIDENTIALITY },
      ] },
      select: { type: true },
    }) : [];
    const accepted = new Set(acknowledgements.map(item => item.type));
    const readyForActivation = accepted.has('PDN_POLICY') && accepted.has('CONFIDENTIALITY');
    const status = decision === 'approve'
      ? (readyForActivation ? 'APPROVED' : 'AWAITING_CONFIRMATION')
      : decision === 'reject' ? 'REJECTED' : 'REVOKED';
    if (decision === 'approve' && readyForActivation && row.role === 'ADMIN') {
      // Revoke only overlapping ADMIN terms before activating the successor; the exclusion constraint is immediate.
      const previous = await tx.roleAppointment.findMany({ where: {
        role: 'ADMIN', status: 'APPROVED', userId: { not: row.userId },
        validFrom: { lte: row.validTo }, validTo: { gte: row.validFrom },
      }, select: { id: true, userId: true } });
      if (previous.length) {
        await tx.roleAppointment.updateMany({ where: { id: { in: previous.map(item => item.id) } }, data: {
          status: 'REVOKED', reviewedAt: new Date(), reviewedById: actor(request).userId,
          reviewNote: 'Полномочия переданы новому администратору по решению Общего собрания.',
        } });
        for (const prior of previous) {
          await appendAuditLog(tx, { actorId: actor(request).userId, action: 'ADMIN_ROLE_APPOINTMENT_REVOKED', entity: 'RoleAppointment', entityId: prior.id,
            meta: { transferredToAppointmentId: row.id, reason: 'GENERAL_ASSEMBLY_DECISION' }, ip: request.ip });
        }
        for (const previousUserId of [...new Set(previous.map(item => item.userId))]) {
          const fallback = await tx.userRole.findFirst({ where: { userId: previousUserId, role: { not: 'ADMIN' } }, orderBy: { assignedAt: 'asc' }, select: { role: true } });
          await tx.user.update({ where: { id: previousUserId }, data: { activeRole: fallback?.role ?? 'USER_NON_MEMBER' } });
        }
      }
    }
    const updated = await tx.roleAppointment.update({ where: { id: row.id }, data: {
      status, reviewedAt: new Date(), reviewedById: actor(request).userId,
      reviewNote: typeof input.note === 'string' ? input.note.trim().slice(0, 2000) : null,
      ...(decision === 'approve' ? { evidenceType: input.evidenceType, evidenceCheckedAt: new Date() } : {}),
    } });
    if (decision === 'approve' && readyForActivation) {
      // ADMIN authority is derived from the approved appointment, not a mutable role row.
      if (row.role !== 'ADMIN') {
        await tx.userRole.upsert({ where: { userId_role: { userId: row.userId, role: row.role } }, create: { userId: row.userId, role: row.role }, update: {} });
      }
      await tx.user.update({ where: { id: row.userId }, data: { activeRole: row.role } });
    }
    await appendAuditLog(tx, { actorId: actor(request).userId, action: 'ROLE_APPOINTMENT_' + status, entity: 'RoleAppointment', entityId: row.id,
      meta: { userId: row.userId, role: row.role, status, basisDocument: row.basisDocument, validFrom: row.validFrom.toISOString(), validTo: row.validTo.toISOString(), note: input.note ?? null }, ip: request.ip });
    if (idempotencyKey) {
      await tx.idempotencyRecord.update({
        where: { actorId_scope_key: { actorId: idempotencyActorId, scope: idempotencyScope, key: idempotencyKey } },
        data: { status: 'COMPLETED', statusCode: 200, responseBody: updated as never, completedAt: new Date() },
      });
    }
    return { row: updated };
    });
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    if (code === 'P2002' || code === 'P2004') return reply.code(409).send({ error: 'ROLE_APPOINTMENT_CONFLICT' });
    throw error;
  }
  if ('error' in result) return reply.code(result.error === 'ROLE_APPOINTMENT_NOT_FOUND' ? 404 : 409).send({ error: result.error });
  if ('replay' in result) return reply.code(result.statusCode ?? 200).send(result.replay);
  await sendExternalNotification({ event: 'registration.decided', entityId: result.row.id, summary: 'Администратор зафиксировал решение по заявке на должностное полномочие.' });
  return result.row;
});


app.get('/api/admin/memberships', async (request, reply) => {
  if (!requireAdminRole(request, reply)) return;
  return prisma.cooperativeMembership.findMany({
    include: { user: { select: { id: true, fullName: true, phone: true, roles: { select: { role: true } } } } },
    orderBy: [{ status: 'asc' }, { joinedAt: 'desc' }], take: 1000,
  });
});
app.post('/api/admin/memberships/:userId/confirm', async (request, reply) => {
  if (!requireAdminRole(request, reply)) return;
  const { userId } = request.params as { userId: string };
  const input = body<{ protocolRef?: string; joinedAt?: string; memberBookNo?: string }>(request);
  const protocolRef = typeof input.protocolRef === 'string' ? input.protocolRef.trim() : '';
  const joinedAt = dateValue(input.joinedAt);
  if (protocolRef.length < 3 || protocolRef.length > 500 || !joinedAt || joinedAt > new Date()) return reply.code(400).send({ error: 'MEMBERSHIP_EVIDENCE_REQUIRED' });
  const result = await prisma.$transaction(async tx => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, activeRole: true, roles: { select: { role: true } } } });
    if (!user) return null;
    const active = await tx.cooperativeMembership.findFirst({ where: { userId, status: 'ACTIVE' } });
    if (active) return { conflict: 'ACTIVE_MEMBERSHIP_ALREADY_EXISTS' as const };
    const membership = await tx.cooperativeMembership.create({ data: {
      userId, status: 'ACTIVE', joinedAt, protocolRef,
      memberBookNo: typeof input.memberBookNo === 'string' && input.memberBookNo.trim() ? input.memberBookNo.trim().slice(0,100) : null,
    } });
    await tx.userRole.upsert({ where: { userId_role: { userId, role: 'GARDENER_MEMBER' } }, create: { userId, role: 'GARDENER_MEMBER' }, update: {} });
    await tx.user.update({ where: { id: userId }, data: { activeRole: user.activeRole === 'USER_NON_MEMBER' ? 'GARDENER_MEMBER' : user.activeRole } });
    await appendAuditLog(tx, { actorId: actor(request).userId, action: 'MEMBERSHIP_CONFIRMED', entity: 'CooperativeMembership', entityId: membership.id,
      meta: { userId, protocolRef, joinedAt: joinedAt.toISOString(), memberBookNo: membership.memberBookNo }, ip: request.ip });
    return membership;
  });
  if (!result) return reply.code(404).send({ error: 'USER_NOT_FOUND' });
  if ('conflict' in result) return reply.code(409).send({ error: result.conflict });
  return reply.code(201).send(result);
});
app.post('/api/admin/memberships/:membershipId/exit', async (request, reply) => {
  if (!requireAdminRole(request, reply)) return;
  const { membershipId } = request.params as { membershipId: string };
  const input = body<{ protocolRef?: string; endedAt?: string }>(request);
  const protocolRef = typeof input.protocolRef === 'string' ? input.protocolRef.trim() : '';
  const endedAt = dateValue(input.endedAt);
  if (protocolRef.length < 3 || protocolRef.length > 500 || !endedAt) return reply.code(400).send({ error: 'MEMBERSHIP_EXIT_EVIDENCE_REQUIRED' });
  const result = await prisma.$transaction(async tx => {
    const membership = await tx.cooperativeMembership.findUnique({ where: { id: membershipId } });
    if (!membership || membership.status !== 'ACTIVE') return null;
    const membershipUser = await tx.user.findUnique({ where: { id: membership.userId }, select: { activeRole: true, roles: { select: { role: true } } } });
    if (!membershipUser) throw new Error('MEMBERSHIP_USER_NOT_FOUND');
    const updated = await tx.cooperativeMembership.update({ where: { id: membershipId }, data: { status: 'EXITED', endedAt, exitProtocolRef: protocolRef } });
    await tx.userRole.upsert({ where: { userId_role: { userId: membership.userId, role: 'USER_NON_MEMBER' } }, create: { userId: membership.userId, role: 'USER_NON_MEMBER' }, update: {} });
    const fallbackRole = membershipUser?.roles.find(item => item.role !== 'GARDENER_MEMBER')?.role ?? 'USER_NON_MEMBER';
    await tx.user.update({ where: { id: membership.userId }, data: { activeRole: membershipUser?.activeRole === 'GARDENER_MEMBER' ? fallbackRole : membershipUser.activeRole } });
    await appendAuditLog(tx, { actorId: actor(request).userId, action: 'MEMBERSHIP_EXITED', entity: 'CooperativeMembership', entityId: membership.id,
      meta: { userId: membership.userId, protocolRef, endedAt: endedAt.toISOString() }, ip: request.ip });
    return updated;
  });
  if (!result) return reply.code(404).send({ error: 'ACTIVE_MEMBERSHIP_NOT_FOUND' });
  return result;
});

function requireAdminRole(request: FastifyRequest, reply: import('fastify').FastifyReply): boolean {
  if (!isPlatformAdmin(actor(request).roles)) {
    reply.code(403).send({ error: 'ADMIN_REQUIRED' });
    return false;
  }
  return true;
}

const adminUserSelect = {
  id: true, phone: true, fullName: true, activeRole: true, createdAt: true,
  roles: { select: { role: true }, orderBy: { assignedAt: 'asc' as const } },
} as const;

app.get('/api/admin/users', async (request, reply) => {
  if (!requireAdminRole(request, reply)) return;
  const users = await prisma.user.findMany({ select: adminUserSelect, orderBy: { fullName: 'asc' }, take: 2000 });
  return users.map(user => ({ ...user, roles: user.roles.map(item => item.role) }));
});

app.post('/api/admin/users', async (request, reply) => {
  if (!requireAdminRole(request, reply)) return;
  const input = body<{ phone?: string; fullName?: string; password?: string; roles?: RoleCode[]; activeRole?: RoleCode }>(request);
  const phone = typeof input.phone === 'string' ? input.phone.trim() : '';
  const fullName = typeof input.fullName === 'string' ? input.fullName.trim() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  const roles = Array.isArray(input.roles) ? [...new Set(input.roles)] : [];
  const activeRole = input.activeRole;
  if (!/^\+79\d{9}$/.test(phone) || fullName.length < 2 || fullName.length > 200 ||
      password.length < 12 || password.length > 128 || !roles.length ||
      roles.some(role => !ROLE_CODES.includes(role)) || !activeRole ||
      !ROLE_CODES.includes(activeRole) || !roles.includes(activeRole) ||
      roles.some(role => APPOINTMENT_ROLES.has(role) || role === 'GARDENER_MEMBER')) {
    return reply.code(400).send({ error: 'INVALID_ADMIN_USER_INPUT' });
  }
  try {
    const passwordHash = await bcryptHash(password, 12);
    const created = await prisma.$transaction(async tx => {
      const user = await tx.user.create({
        data: { phone, fullName, passwordHash, activeRole,
          roles: { create: roles.map(role => ({ role })) } },
        select: adminUserSelect,
      });
      await appendAuditLog(tx, { actorId: actor(request).userId, action: 'ADMIN_USER_CREATED', entity: 'User', entityId: user.id,
        meta: { phone, fullName, roles, activeRole }, ip: request.ip });
      return user;
    });
    return reply.code(201).send({ ...created, roles: created.roles.map(item => item.role) });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error &&
        (error.code === 'P2002' || error.code === '23505')) {
      return reply.code(409).send({ error: roles.includes('ADMIN') ? 'ADMIN_ROLE_ALREADY_ASSIGNED' : 'USER_PHONE_ALREADY_EXISTS' });
    }
    throw error;
  }
});

app.patch('/api/admin/users/:userId', async (request, reply) => {
  if (!requireAdminRole(request, reply)) return;
  const { userId } = request.params as { userId: string };
  const input = body<{ phone?: string; fullName?: string; password?: string; roles?: RoleCode[]; activeRole?: RoleCode }>(request);
  const phone = typeof input.phone === 'string' ? input.phone.trim() : '';
  const fullName = typeof input.fullName === 'string' ? input.fullName.trim() : '';
  const roles = Array.isArray(input.roles) ? [...new Set(input.roles)] : [];
  const activeRole = input.activeRole;
  if (!/^\+79\d{9}$/.test(phone) || fullName.length < 2 || fullName.length > 200 ||
      !roles.length || roles.some(role => !ROLE_CODES.includes(role)) ||
      !activeRole || !ROLE_CODES.includes(activeRole) || !roles.includes(activeRole) ||
      (roles.includes('ADMIN') && activeRole !== 'ADMIN') ||
      (input.password !== undefined && (typeof input.password !== 'string' || input.password.length < 12 || input.password.length > 128))) {
    return reply.code(400).send({ error: 'INVALID_ADMIN_USER_INPUT' });
  }
  try {
    const passwordHash = typeof input.password === 'string' ? await bcryptHash(input.password, 12) : undefined;
    const updated = await prisma.$transaction(async tx => {
      const existing = await tx.user.findUnique({ where: { id: userId }, select: { id: true, phone: true, fullName: true, activeRole: true, roles: { select: { role: true } } } });
      if (!existing) return null;
      // Never allow the only technical administrator to remove their own ADMIN role.
      if (existing.roles.some(item => item.role === 'ADMIN') && !roles.includes('ADMIN')) {
        return { conflict: 'LAST_ADMIN_REQUIRED' as const };
      }
      if (roles.includes('ADMIN') && !existing.roles.some(item => item.role === 'ADMIN')) {
        return { conflict: 'ADMIN_REQUIRES_GENERAL_ASSEMBLY_APPOINTMENT' as const };
      }
      const protectedRoles = ['CHAIRMAN','BOARD','ACCOUNTANT','AUDITOR','GARDENER_MEMBER'] as const;
      const existingRoles = new Set(existing.roles.map(item => item.role));
      for (const role of protectedRoles) {
        if (roles.includes(role) && !existingRoles.has(role)) {
          return { conflict: role === 'GARDENER_MEMBER' ? 'MEMBERSHIP_REQUIRES_GENERAL_ASSEMBLY_DECISION' as const : 'ROLE_REQUIRES_DOCUMENTED_APPOINTMENT' as const };
        }
        if (existingRoles.has(role) && !roles.includes(role)) {
          return { conflict: role === 'GARDENER_MEMBER' ? 'MEMBERSHIP_CHANGE_REQUIRES_DOCUMENTED_DECISION' as const : 'ROLE_CHANGE_REQUIRES_APPOINTMENT_REVOCATION' as const };
        }
      }
      // Preserve old role-assignment rows as history. Current authorization is
      // filtered by membership and in-term appointment evidence in authenticateSession.
      for (const role of roles) {
        await tx.userRole.upsert({
          where: { userId_role: { userId, role } },
          create: { userId, role },
          update: {},
        });
      }
      const user = await tx.user.update({
        where: { id: userId },
        data: { phone, fullName, activeRole, ...(passwordHash ? { passwordHash } : {}) },
        select: adminUserSelect,
      });
      await appendAuditLog(tx, { actorId: actor(request).userId, action: 'ADMIN_USER_UPDATED', entity: 'User', entityId: user.id,
        meta: { before: { phone: existing.phone, fullName: existing.fullName, activeRole: existing.activeRole, roles: existing.roles.map(item => item.role) },
          after: { phone, fullName, activeRole, roles }, passwordChanged: passwordHash !== undefined }, ip: request.ip });
      return user;
    });
    if (!updated) return reply.code(404).send({ error: 'USER_NOT_FOUND' });
    if ('conflict' in updated) return reply.code(409).send({ error: updated.conflict });
    return { ...updated, roles: updated.roles.map(item => item.role) };
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error &&
        (error.code === 'P2002' || error.code === '23505')) {
      return reply.code(409).send({ error: roles.includes('ADMIN') ? 'ADMIN_ROLE_ALREADY_ASSIGNED' : 'USER_PHONE_ALREADY_EXISTS' });
    }
    throw error;
  }
});


app.post('/api/auth/login', async (request, reply) => {
  const input = body<{ login?: string; password?: string; captcha?: { token?: string; answer?: string; response?: string } }>(request);
  if ((input.captcha || process.env.SMARTCAPTCHA_SERVER_KEY || process.env.TURNSTILE_SECRET_KEY) && !await verifyCaptcha(input.captcha ?? {}, request.ip)) return reply.code(400).send({ error: 'CAPTCHA_INVALID' });
  if (!input.login || !input.password) return reply.code(400).send({ error: 'LOGIN_AND_PASSWORD_REQUIRED' });
  const user = await prisma.user.findFirst({
    where: { OR: [{ email: input.login.trim().toLowerCase() }, { phone: input.login.trim() }] },
    select: { id: true, passwordHash: true, activeRole: true, totpEnabled: true, roles: { select: { role: true }, orderBy: { assignedAt: 'asc' } } },
  });
  if (!user || !user.roles.length || !(await validateLoginPassword(input.password, user.passwordHash))) {
    return reply.code(401).send({ error: 'INVALID_CREDENTIALS' });
  }
  const roles = user.roles.map((item) => item.role);
  const activeRole = roles.includes(user.activeRole) ? user.activeRole : roles[0]!;
  if (user.totpEnabled) {
    const challengeToken = await createMfaLoginChallenge(prisma, user.id);
    await appendAuditLog(prisma, { actorId: user.id, action: 'MFA_LOGIN_CHALLENGE_ISSUED', entity: 'User', entityId: user.id, ip: request.ip });
    return { mfaRequired: true, challengeToken, expiresInSeconds: 300 };
  }
  if (activeRole !== user.activeRole) await prisma.user.update({ where: { id: user.id }, data: { activeRole } });
  setSessionCookie(reply, issueSessionToken(user.id, activeRole));
  await appendAuditLog(prisma, { actorId: user.id, action: 'AUTH_LOGIN', entity: 'User', entityId: user.id, ip: request.ip });
  return { userId: user.id, assignedRoles: roles, activeRole };
});

app.post('/api/auth/mfa/verify', async (request, reply) => {
  const input = body<{ challengeToken?: string; code?: string }>(request);
  try {
    const result = await verifyMfaLoginChallenge(prisma, input.challengeToken ?? '', input.code ?? '', request.ip);
    if (!result.roles.length) return reply.code(401).send({ error: 'INVALID_CREDENTIALS' });
    const activeRole = result.roles.includes(result.activeRole) ? result.activeRole : result.roles[0]!;
    setSessionCookie(reply, issueSessionToken(result.userId, activeRole));
    await appendAuditLog(prisma, { actorId: result.userId, action: 'AUTH_LOGIN', entity: 'User', entityId: result.userId, meta: { mfa: true }, ip: request.ip });
    return { userId: result.userId, assignedRoles: result.roles, activeRole };
  } catch (error) {
    return reply.code(401).send({ error: error instanceof Error ? error.message : 'MFA_VERIFICATION_FAILED' });
  }
});

app.get('/api/auth/mfa/status', async (request) => mfaStatus(prisma, actor(request).userId));
app.post('/api/auth/mfa/setup', async (request, reply) => {
  const input = body<{ password?: string }>(request);
  try { return await beginMfaSetup(prisma, actor(request).userId, input.password ?? ''); }
  catch (error) {
    const message = error instanceof Error ? error.message : 'MFA_SETUP_FAILED';
    return reply.code(message === 'MFA_ENCRYPTION_KEY_MISSING_OR_INVALID' ? 503 : 400).send({ error: message });
  }
});
app.post('/api/auth/mfa/confirm', async (request, reply) => {
  const input = body<{ code?: string }>(request);
  try { return await confirmMfaSetup(prisma, actor(request).userId, input.code ?? '', request.ip); }
  catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : 'MFA_CONFIRM_FAILED' }); }
});
app.post('/api/auth/mfa/disable', async (request, reply) => {
  const input = body<{ password?: string; code?: string }>(request);
  try { return await disableMfa(prisma, actor(request).userId, input.password ?? '', input.code ?? '', request.ip); }
  catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : 'MFA_DISABLE_FAILED' }); }
});

app.post('/api/auth/logout', async (request, reply) => {
  const current = await tryAuthenticateSession(prisma, request);
  const revoked = current ? await revokeCurrentSession(prisma, request) : false;
  clearSessionCookie(reply);
  if (current && revoked) {
    await appendAuditLog(prisma, { actorId: current.userId, action: 'AUTH_LOGOUT', entity: 'User', entityId: current.userId,
      meta: { sessionRevoked: true, scope: 'CURRENT_SESSION' }, ip: request.ip });
  }
  return { success: true };
});


app.get('/api/auth/esia/status', async () => esiaStatus());
app.get('/api/auth/esia/start', async (request, reply) => {
  try {
    const result = await beginEsiaLogin();
    reply.header('Set-Cookie', `esia_state=${encodeURIComponent(result.state)}; Path=/api/auth/esia; Max-Age=600; HttpOnly; Secure; SameSite=Lax`);
    await recordEsiaAttempt(prisma, 'ESIA_LOGIN_STARTED', request.ip);
    return reply.redirect(result.url);
  } catch (error) {
    if (error instanceof Error && error.message === 'ESIA_NOT_CONFIGURED') return reply.code(503).send({ error: 'ESIA_NOT_CONFIGURED' });
    throw error;
  }
});
app.get('/api/auth/esia/callback', async (request, reply) => {
  const query = request.query as { code?: string; state?: string; error?: string };
  const stateCookie = (request.headers.cookie ?? '').split(';').map((part) => part.trim()).find((part) => part.startsWith('esia_state='))?.slice('esia_state='.length);
  reply.header('Set-Cookie', 'esia_state=; Path=/api/auth/esia; Max-Age=0; HttpOnly; Secure; SameSite=Lax');
  if (query.error || !query.code || !query.state || !stateCookie || decodeURIComponent(stateCookie) !== query.state) {
    await recordEsiaAttempt(prisma, 'ESIA_LOGIN_REJECTED', request.ip);
    return reply.code(400).send({ error: 'ESIA_AUTHORIZATION_FAILED' });
  }
  try {
    const linked = await completeEsiaLogin(prisma, { code: query.code, state: query.state, ip: request.ip });
    const linkedUser = await prisma.user.findUnique({ where: { id: linked.userId }, select: { totpEnabled: true } });
    if (linkedUser?.totpEnabled) return reply.code(401).send({ error: 'MFA_REQUIRED_USE_PASSWORD_LOGIN' });
    const activeRole = linked.roles[0]!;
    await prisma.user.update({ where: { id: linked.userId }, data: { activeRole } });
    setSessionCookie(reply, issueSessionToken(linked.userId, activeRole));
    return reply.redirect(process.env.APP_ORIGIN || '/');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ESIA_LOGIN_FAILED';
    return reply.code(message === 'ESIA_NOT_CONFIGURED' ? 503 : 401).send({ error: message });
  }
});
app.post('/api/appeals', async (request,reply) => { try { return await createAppeal(prisma, actor(request), body<{ recipient: 'CHAIRMAN' | 'BOARD'; subject: string; body: string; consentAccepted?: boolean }>(request), request.ip); } catch(error) { if(error instanceof Error&&error.message==='PDN_CONSENT_REQUIRED')return reply.code(422).send({error:'PDN_CONSENT_REQUIRED',message:'Для отправки обращения необходимо согласие на обработку персональных данных.'}); throw error; } });
app.get('/api/appeals/mine', async (request) => listMyAppeals(prisma, actor(request)));
app.get('/api/appeals/inbox', async (request) => listAppealsInbox(prisma, actor(request)));
app.get('/api/appeals/:ticketId', async (request) => {
  const { ticketId } = request.params as { ticketId: string };
  return getAppeal(prisma, actor(request), ticketId);
});
app.post('/api/appeals/:ticketId/replies', async (request) => {
  const { ticketId } = request.params as { ticketId: string };
  return replyToAppeal(prisma, actor(request), ticketId, body<{ body: string }>(request).body, request.ip);
});
app.patch('/api/appeals/:ticketId/status', async (request) => {
  const { ticketId } = request.params as { ticketId: string };
  return setAppealStatus(prisma, actor(request), ticketId, body<{ status: 'OPEN' | 'IN_PROGRESS' | 'ANSWERED' | 'CLOSED' }>(request).status, request.ip);
});

app.post('/api/integrations/max/webhook', async (request, reply) => {
  const result = await handleMaxWebhook(prisma, request.headers['x-max-bot-api-secret'], request.body);
  if (result.status === 'MAX_NOT_CONFIGURED') return reply.code(503).send(result);
  if (result.status === 'INVALID_WEBHOOK_SECRET') return reply.code(401).send(result);
  return result;
});


app.post('/api/webhooks/max', async (request, reply) => {
  const raw = (request as FastifyRequest & { rawBody?: string }).rawBody ?? JSON.stringify(request.body ?? {});
  const result = await handleMessengerWebhook(prisma, 'max', request.headers, raw);
  if (result.status === 'NOT_CONFIGURED') return reply.code(503).send(result);
  if (result.status === 'INVALID_SIGNATURE') return reply.code(401).send(result);
  return result;
});
app.get('/api/webhooks/whatsapp', async (request, reply) => {
  const query = request.query as Record<string, string | undefined>;
  if (!verifyWhatsAppSubscription(query['hub.mode'], query['hub.verify_token'])) return reply.code(403).send('Forbidden');
  return reply.type('text/plain').send(query['hub.challenge'] ?? '');
});
app.post('/api/webhooks/whatsapp', async (request, reply) => {
  const raw = (request as FastifyRequest & { rawBody?: string }).rawBody ?? JSON.stringify(request.body ?? {});
  const result = await handleMessengerWebhook(prisma, 'whatsapp', request.headers, raw);
  if (result.status === 'NOT_CONFIGURED') return reply.code(503).send(result);
  if (result.status === 'INVALID_SIGNATURE') return reply.code(401).send(result);
  return result;
});
app.get('/api/messengers/whatsapp/link-status', async (request) => {
  const link = await prisma.messengerConversationLink.findUnique({ where: { userId_channel: { userId: actor(request).userId, channel: 'whatsapp' } }, select: { consentedAt: true, revokedAt: true, initiatedByUser: true } });
  return { linked: Boolean(link && !link.revokedAt && link.initiatedByUser), consentedAt: link?.consentedAt ?? null };
});
app.get('/api/max/link-status', async (request) => {
  const link = await new PrismaMaxConversationLinkStore(prisma).findActiveVoluntaryLink(actor(request).userId);
  return { linked: Boolean(link), consentedAt: link?.consentedAt ?? null };
});
app.post('/api/messengers/whatsapp/link-challenge', async (request, reply) => {
  if (process.env.WHATSAPP_BOT_ENABLED !== 'true' || !process.env.WHATSAPP_ACCESS_TOKEN?.trim()) return reply.code(503).send({ error: 'WHATSAPP_NOT_CONFIGURED' });
  try {
    const result = await new PrismaMessengerBindingStore(prisma).createChallenge(actor(request).userId, 'whatsapp');
    return { status: 'CHALLENGE_CREATED', ...result };
  } catch { return reply.code(500).send({ error: 'MESSENGER_BINDING_FAILED' }); }
});
app.post('/api/messengers/whatsapp/unlink', async (request, reply) => {
  try { return await new PrismaMessengerBindingStore(prisma).revoke(actor(request).userId, 'whatsapp'); }
  catch { return reply.code(500).send({ error: 'MESSENGER_UNLINK_FAILED' }); }
});
app.post('/api/max/unlink', async (request, reply) => {
  const userId = actor(request).userId;
  try {
    const link = await new PrismaMaxConversationLinkStore(prisma).findActiveVoluntaryLink(userId);
    if (!link) return { revoked: false };
    const result = await new PrismaMaxConversationLinkStore(prisma).revokeByMaxIdentity({ chatId: link.chatId, maxUserId: link.maxUserId, revokedAt: new Date() });
    if (result) await appendAuditLog(prisma, { actorId: userId, action: 'MAX_ACCOUNT_LINK_REVOKED', entity: 'User', entityId: userId, meta: { source: 'personal_cabinet' } });
    return { revoked: Boolean(result) };
  } catch { return reply.code(500).send({ error: 'MAX_UNLINK_FAILED' }); }
});
app.post('/api/max/link-challenge', async (request, reply) => {
  try {
    return await createMaxBindingChallenge(prisma, actor(request).userId);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'MAX_BINDING_NOT_CONFIGURED';
    return reply.code(message === 'MAX_NOT_CONFIGURED' ? 503 : 500).send({ error: message });
  }
});

app.get('/api/auth/session', async (request) => {
  const current = actor(request);
  return { userId: current.userId, assignedRoles: current.roles, activeRole: current.activeRole };
});

// Compatibility endpoint for clients that use the conventional /auth/me path.
// It remains protected by the global session preHandler (not listed in publicPaths).
app.get('/api/auth/me', async (request) => {
  const current = actor(request);
  return { userId: current.userId, assignedRoles: current.roles, activeRole: current.activeRole, permissions: permissionsForRoles(current.roles) };
});

app.post('/api/auth/active-role', async (request, reply) => {
  const current = actor(request);
  const input = body<{ activeRole?: RoleCode }>(request);
  if (!input.activeRole || !ROLE_CODES.includes(input.activeRole) || !current.roles.includes(input.activeRole)) {
    return reply.code(403).send({ error: 'ROLE_NOT_ASSIGNED' });
  }
  await prisma.user.update({ where: { id: current.userId }, data: { activeRole: input.activeRole } });
  await appendAuditLog(prisma, { actorId: current.userId, action: 'AUTH_ACTIVE_ROLE_CHANGED', entity: 'User', entityId: current.userId, meta: { activeRole: input.activeRole }, ip: request.ip });
  setSessionCookie(reply, issueSessionToken(current.userId, input.activeRole));
  return { userId: current.userId, assignedRoles: current.roles, activeRole: input.activeRole };
});

app.get('/api/authorization/me', async (request) => {
  const current = actor(request);
  return { userId: current.userId, assignedRoles: current.roles, activeRole: current.activeRole, permissions: permissionsForRoles(current.roles) };
});

app.get('/api/billing/charges', async (request) => listCharges(prisma, actor(request)));
app.get('/api/payments/capabilities', async (request) => {
  const current = actor(request);
  const canCreate = hasPermission(current.roles, 'payments:create_own');
  if (!canCreate && !hasPermission(current.roles, 'billing:read_all')) throw new Error('FORBIDDEN:payments:create_own');
  return { ...paymentCapabilities(), canCreate };
});
app.post('/api/billing/charges/generate', async (request) => {
  const input = body<{ periodYm: string; categories?: ChargeCategoryContract[] }>(request);
  return generatePeriodCharges(prisma, actor(request), input);
});
app.post('/api/billing/electricity/accrue', async (request) => accrueVerifiedElectricity(prisma, actor(request), body<{ periodYm: string }>(request)));
app.post('/api/billing/charges/:chargeId/penalty', async (request) => {
  const { chargeId } = request.params as { chargeId: string };
  return accrueChargePenalty(prisma, actor(request), chargeId);
});

app.get('/api/calendar/events', async (request) => {
  const query = request.query as { from?: string; to?: string };
  return listCalendarEvents(prisma, actor(request), { from: dateValue(query.from), to: dateValue(query.to) });
});
app.post('/api/calendar/events', async (request) => {
  const input = body<{ title: string; kind: string; startsAt: string; endsAt: string; description?: string | null }>(request);
  const startsAt = dateValue(input.startsAt); const endsAt = dateValue(input.endsAt);
  if (!startsAt || !endsAt) throw new Error('INVALID_EVENT_DATES');
  return createCalendarEvent(prisma, actor(request), { ...input, startsAt, endsAt });
});


app.get('/api/public/guest-chat/messages', async (request) => {
  const query = request.query as { take?: string };
  const take = Math.min(Math.max(Number(query.take ?? 40) || 40, 1), 80);
  return prisma.publicGuestMessage.findMany({
    where: { status: 'APPROVED' },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take,
    select: { id: true, body: true, createdAt: true },
  });
});

app.post('/api/public/guest-chat/messages', async (request, reply) => {
  const input = body<{ body?: string; captcha?: { token?: string; answer?: string; response?: string } }>(request);
  let captchaOk = false;
  try { captchaOk = await verifyCaptcha(input.captcha ?? {}, request.ip); }
  catch { return reply.code(503).send({ error: 'CAPTCHA_CONFIGURATION_INVALID' }); }
  if (!captchaOk) return reply.code(400).send({ error: 'CAPTCHA_INVALID' });
  const raw = typeof input.body === 'string' ? input.body.normalize('NFKC').replace(/<[^>]*>/g, ' ').replace(/[ \t]+/g, ' ').trim() : '';
  if (raw.length < 5) return reply.code(400).send({ error: 'MESSAGE_TOO_SHORT' });
  if (raw.length > 1200) return reply.code(400).send({ error: 'MESSAGE_TOO_LONG' });
  if (/https?:\/\/|www\./i.test(raw)) return reply.code(400).send({ error: 'LINKS_NOT_ALLOWED_IN_GUEST_CHAT' });
  const safe = raw
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[почта скрыта]')
    .replace(/(?:\+?7|8)[\s(.-]*\d{3}[\s).-]*\d{3}[\s.-]*\d{2}[\s.-]*\d{2}/g, '[телефон скрыт]')
    .replace(/(?:ул\.|улица|д\.|дом)\s*[^,;\n]+/gi, '[адрес скрыт]');
  const ipHash = createHmac('sha256', process.env.JWT_SECRET || process.env.CAPTCHA_HMAC_SECRET || 'spk-guest-chat-rate-limit')
    .update(request.ip).digest('hex');
  const recent = await prisma.publicGuestMessage.count({
    where: { ipHash, createdAt: { gte: new Date(Date.now() - 15 * 60_000) } },
  });
  if (recent >= 3) return reply.code(429).send({ error: 'GUEST_CHAT_RATE_LIMIT' });
  const created = await prisma.publicGuestMessage.create({
    data: { body: safe, ipHash, status: 'PENDING' },
    select: { id: true, createdAt: true },
  });
  return reply.code(202).send({ id: created.id, createdAt: created.createdAt, status: 'PENDING', message: 'Сообщение отправлено на проверку модератору.' });
});

app.get('/api/admin/guest-chat/messages', async (request) => {
  const current = actor(request);
  requirePermission(current, 'chat:moderate');
  return prisma.publicGuestMessage.findMany({
    where: { status: 'PENDING' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: 100,
    select: { id: true, body: true, createdAt: true },
  });
});

app.patch('/api/admin/guest-chat/messages/:messageId', async (request, reply) => {
  const current = actor(request);
  requirePermission(current, 'chat:moderate');
  const { messageId } = request.params as { messageId: string };
  const input = body<{ status?: string }>(request);
  if (input.status !== 'APPROVED' && input.status !== 'REJECTED') return reply.code(400).send({ error: 'GUEST_MESSAGE_STATUS_INVALID' });
  const existing = await prisma.publicGuestMessage.findUnique({ where: { id: messageId }, select: { id: true, status: true } });
  if (!existing) return reply.code(404).send({ error: 'GUEST_MESSAGE_NOT_FOUND' });
  const updated = await prisma.publicGuestMessage.update({
    where: { id: messageId },
    data: { status: input.status, moderatedAt: new Date(), moderatedById: current.userId },
    select: { id: true, status: true, moderatedAt: true },
  });
  await appendAuditLog(prisma, { actorId: current.userId, action: input.status === 'APPROVED' ? 'GUEST_CHAT_MESSAGE_APPROVED' : 'GUEST_CHAT_MESSAGE_REJECTED', entity: 'PublicGuestMessage', entityId: messageId, meta: { previousStatus: existing.status, status: input.status }, ip: request.ip });
  return updated;
});

app.get('/api/chat/:channel/messages', async (request) => {
  const { channel } = request.params as { channel: string };
  const query = request.query as { take?: string };
  return listChannelMessages(prisma, actor(request), channel, query.take ? Number(query.take) : 50);
});
app.post('/api/chat/:channel/messages', async (request) => {
  const { channel } = request.params as { channel: string };
  return createChannelMessage(prisma, actor(request), { ...body<{ body: string; replyToId?: string | null }>(request), channelSlug: channel });
});
app.get('/api/private-chats/contacts', async (request) => {
  const query = request.query as { q?: string };
  return searchPrivateChatContacts(prisma, actor(request), query.q ?? '');
});
app.get('/api/private-chats', async (request) => listPrivateConversations(prisma, actor(request)));
app.post('/api/private-chats', async (request) => createPrivateConversation(prisma, actor(request), body<{ userIds: string[]; title?: string }>(request)));
app.get('/api/private-chats/:conversationId/messages', async (request) => {
  const { conversationId } = request.params as { conversationId: string };
  const query = request.query as { take?: string };
  return listPrivateMessages(prisma, actor(request), conversationId, query.take ? Number(query.take) : 60);
});
app.post('/api/private-chats/:conversationId/messages', { bodyLimit: 12 * 1024 * 1024 }, async (request) => {
  const { conversationId } = request.params as { conversationId: string };
  return createPrivateMessage(prisma, actor(request), conversationId, body<{ body?: string; replyToId?: string | null; attachment?: { fileName: string; mimeType: string; contentBase64: string } }>(request));
});
app.patch('/api/private-chats/:conversationId/messages/:messageId', async (request) => {
  const { conversationId, messageId } = request.params as { conversationId: string; messageId: string };
  return editPrivateMessage(prisma, actor(request), conversationId, messageId, body<{ body: string }>(request).body);
});
app.delete('/api/private-chats/:conversationId/messages/:messageId', async (request) => {
  const { conversationId, messageId } = request.params as { conversationId: string; messageId: string };
  return softDeletePrivateMessage(prisma, actor(request), conversationId, messageId);
});
app.post('/api/private-chats/:conversationId/read', async (request) => {
  const { conversationId } = request.params as { conversationId: string };
  return markPrivateConversationRead(prisma, actor(request), conversationId);
});
app.post('/api/private-chats/:conversationId/messages/:messageId/reactions', async (request) => {
  const { conversationId, messageId } = request.params as { conversationId: string; messageId: string };
  return togglePrivateMessageReaction(prisma, actor(request), conversationId, messageId, body<{ emoji: string }>(request).emoji);
});
app.get('/api/private-chats/:conversationId/attachments/:attachmentId/download', async (request) => {
  const { conversationId, attachmentId } = request.params as { conversationId: string; attachmentId: string };
  return downloadPrivateMessageAttachment(prisma, actor(request), conversationId, attachmentId);
});
app.post('/api/private-chats/:conversationId/members', async (request) => {
  const { conversationId } = request.params as { conversationId: string };
  return addPrivateConversationMember(prisma, actor(request), conversationId, body<{ userId: string }>(request).userId);
});
app.delete('/api/private-chats/:conversationId/members/:userId', async (request) => {
  const { conversationId, userId } = request.params as { conversationId: string; userId: string };
  return removePrivateConversationMember(prisma, actor(request), conversationId, userId);
});

app.get('/api/forum/topics', async (request) => {
  const query = request.query as { take?: string };
  // Forum reading stays public, but a valid session is resolved opportunistically so
  // authenticated readers receive their own likedByMe state without making the route private.
  let current = request.actor;
  if (!current && request.headers.cookie) {
    try { current = await authenticateSession(prisma, request); } catch { /* public read remains available */ }
  }
  return listForumTopics(prisma, current ?? undefined, query.take ? Number(query.take) : 100);
});
app.post('/api/forum/topics', async (request) => {
  const current = actor(request);
  const input = body<{ body: string; category?: string }>(request);
  const created = await createChannelMessage(prisma, current, { ...input, forumCategory: normalizeForumCategory(input.category), channelSlug: 'general' });
  return { id: created.id, body: created.body, category: normalizeForumCategory(input.category), createdAt: created.createdAt, author: { displayName: 'Участник', role: current.roles[0] ?? 'USER_NON_MEMBER' }, replies: [], repliesCount: 0, likesCount: 0, likedByMe: false };
});
app.post('/api/forum/topics/:topicId/replies', async (request) => {
  const { topicId } = request.params as { topicId: string };
  return createForumReply(prisma, actor(request), topicId, body<{ body: string }>(request).body, request.ip);
});
app.post('/api/forum/topics/:topicId/like', async (request) => {
  const { topicId } = request.params as { topicId: string };
  return toggleForumTopicLike(prisma, actor(request), topicId, request.ip);
});
app.patch('/api/forum/topics/:topicId', async (request) => {
  const current = actor(request);
  requirePermission(current, 'chat:use');
  const { topicId } = request.params as { topicId: string };
  const input = body<{ body: string }>(request);
  const text = input.body?.trim() ?? '';
  if (!text) throw new Error('MESSAGE_REQUIRED');
  if (text.length > 10000) throw new Error('MESSAGE_TOO_LONG');
  return prisma.$transaction(async tx => {
    const topic = await tx.chatMessage.findFirst({ where: { id: topicId, replyToId: null, channel: { slug: 'general' } } });
    if (!topic) throw new Error('FORUM_TOPIC_NOT_FOUND');
    if (topic.authorId !== current.userId) requirePermission(current, 'chat:moderate');
    const updated = await tx.chatMessage.update({ where: { id: topicId }, data: { body: text }, include: { author: { select: { id: true, fullName: true } } } });
    await appendAuditLog(tx, { actorId: current.userId, action: 'FORUM_TOPIC_UPDATED', entity: 'ChatMessage', entityId: topicId, meta: { channelSlug: 'general' }, ip: request.ip });
    return updated;
  });
});

app.patch('/api/chat/messages/:messageId/pin', async (request) => {
  const { messageId } = request.params as { messageId: string };
  const input = body<{ pinned: boolean }>(request);
  if (typeof input.pinned !== 'boolean') throw new Error('PINNED_BOOLEAN_REQUIRED');
  return moderateChannelMessage(prisma, actor(request), messageId, input.pinned);
});

app.get('/api/cabinets/member', async (request) => getMemberCabinet(prisma, actor(request)));
app.get('/api/cabinets/non-member', async (request) => getNonMemberCabinet(prisma, actor(request)));
app.get('/api/cabinets/management/:cabinet', async (request, reply) => {
  const { cabinet } = request.params as { cabinet: string };
  const access = { chairman: 'cabinet:chairman', board: 'cabinet:board', accountant: 'cabinet:accountant', auditor: 'cabinet:auditor' } as const;
  if (!(cabinet in access)) return reply.code(404).send({ error: 'CABINET_NOT_FOUND' });
  return getManagementCabinet(prisma, actor(request), access[cabinet as keyof typeof access]);
});
app.get('/api/audit', async (request) => {
  const current = actor(request);
  requirePermission(current, 'audit:read');
  const query = request.query as { take?: string };
  const take = Math.min(Math.max(Number(query.take ?? 100) || 100, 1), 200);
  return prisma.auditLog.findMany({
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take,
    select: { id: true, actorId: true, action: true, entity: true, entityId: true, metaJson: true, createdAt: true, actor: { select: { fullName: true } } },
  });
});

const PERSONAL_DOCUMENT_CATEGORIES = ['RECEIPT', 'RECONCILIATION', 'CLAIM', 'APPLICATION'];
const AUDIT_DOCUMENT_CATEGORIES = ['RECEIPT', 'RECONCILIATION', 'CLAIM', 'CONTRACT', 'WORK_ACT', 'AUDIT_ACT', 'BUDGET'];
const PUBLIC_DOCUMENT_STATUSES = ['APPROVED', 'SIGNED', 'ARCHIVED'];
const DOCUMENT_CATEGORIES = ['RECEIPT','RECONCILIATION','CLAIM','MEETING_NOTICE','AGENDA','BALLOT','PROTOCOL','AUDIT_ACT','CONTRACT','WORK_ACT','CHARTER','BUDGET','LAND','APPLICATION'];
const DOCUMENT_STATUSES = ['DRAFT','IN_REVIEW','APPROVED','SIGNED','ARCHIVED'];

async function documentAccessWhere(current: ReturnType<typeof actor>): Promise<Record<string, unknown>> {
  const roles = current.roles;
  if (roles.includes('ADMIN')) return {};
  if (roles.includes('BOARD')) return boardDocumentAccessWhere(current.userId, roles);
  if (roles.includes('CHAIRMAN')) return { OR: [
    { visibleRoles: { hasSome: roles } },
    { category: { in: PERSONAL_DOCUMENT_CATEGORIES }, ownerUserId: current.userId, workflowStatus: { in: [...PUBLIC_DOCUMENT_STATUSES, 'DRAFT', 'IN_REVIEW'] } },
  ] };
  if (roles.includes('AUDITOR')) return { category: { in: AUDIT_DOCUMENT_CATEGORIES } };
  if (roles.includes('ACCOUNTANT')) return accountantDocumentAccessWhere();
  const [tenures, ownedPlots] = await Promise.all([
    prisma.plotTenure.findMany({
      where: { userId: current.userId, OR: [{ validTo: null }, { validTo: { gt: new Date() } }] },
      select: { plot: { select: { plotNumber: true } } },
    }),
    prisma.plot.findMany({where:{ownerUserId:current.userId},select:{plotNumber:true}}),
  ]);
  const ownPlots = [...new Set([...tenures.map(item => item.plot.plotNumber),...ownedPlots.map(item=>item.plotNumber)])];
  const ownPrivate = {
    category: { in: PERSONAL_DOCUMENT_CATEGORIES },
    OR: [
      { ownerUserId: current.userId, workflowStatus: { in: [...PUBLIC_DOCUMENT_STATUSES, 'DRAFT', 'IN_REVIEW'] } },
      ...(ownPlots.length ? [{ ownerUserId: null, plotNumber: { in: ownPlots }, workflowStatus: { in: PUBLIC_DOCUMENT_STATUSES } }] : []),
    ],
  };
  return {
    AND: [
      {
        OR: [
          { AND: [{ workflowStatus: { in: PUBLIC_DOCUMENT_STATUSES } }, { category: { notIn: PERSONAL_DOCUMENT_CATEGORIES } }, { visibleRoles: { has: rightsholderDocumentVisibilityRole(roles) } }] },
          ownPrivate,
        ],
      },
    ],
  };
}

function canManageDocuments(current: ReturnType<typeof actor>): boolean {
  return current.roles.includes('ADMIN');
}

function canApproveDocuments(current: ReturnType<typeof actor>): boolean {
  return current.roles.includes('CHAIRMAN') || current.roles.includes('BOARD');
}

app.get('/api/documents', async (request) => {
  const current = actor(request);
  requirePermission(current, 'docs:read');
  const query = request.query as { category?: string; year?: string; status?: string; plotNumber?: string; q?: string; includeDeleted?: string };
  const where: Record<string, any> = await documentAccessWhere(current);
  const and = Array.isArray(where.AND) ? [...where.AND] : [];
  if (query.includeDeleted === 'true' && !canManageDocuments(current)) throw new Error('FORBIDDEN_DOCUMENTS_MANAGE');
  if (query.includeDeleted !== 'true') and.push({ deletedAt: null });
  if (query.category && DOCUMENT_CATEGORIES.includes(query.category)) and.push({ category: query.category });
  if (query.year && /^\d{4}$/.test(query.year)) and.push({ documentYear: Number(query.year) });
  if (query.status && DOCUMENT_STATUSES.includes(query.status)) and.push({ workflowStatus: query.status });
  if (query.plotNumber?.trim()) and.push({ plotNumber: query.plotNumber.trim() });
  if (query.q?.trim()) and.push({ OR: [
    { title: { contains: query.q.trim(), mode: 'insensitive' } },
    { searchText: { contains: query.q.trim(), mode: 'insensitive' } },
    { versions: { some: { fileName: { contains: query.q.trim(), mode: 'insensitive' } } } },
  ] });
  if (and.length) where.AND = and;
  return prisma.document.findMany({
    where,
    orderBy: [{ documentYear: 'desc' }, { title: 'asc' }],
    select: { id: true, title: true, category: true, workflowStatus: true, documentYear: true, plotNumber: true, ownerUserId: true, deletedAt: true, versions: { orderBy: { versionNo: 'desc' }, take: 1, select: { id: true, versionNo: true, fileName: true, mimeType: true, sizeBytes: true, sha256: true, createdAt: true } } },
  });
});

app.post('/api/documents/ocr', async (request, reply) => {
  const current = actor(request);
  if (!hasPermission(current.roles, 'docs:write') && !hasPermission(current.roles, 'protocols:write') && !hasPermission(current.roles, 'budget:write_actuals')) {
    return reply.code(403).send({ error: 'FORBIDDEN_DOCUMENT_IMPORT' });
  }
  const input = body<{ fileName?: string; mimeType?: string; contentBase64?: string }>(request);
  const fileName = input.fileName?.split(/[\\/]/).pop()?.trim() ?? '';
  if (!fileName || typeof input.mimeType !== 'string' || typeof input.contentBase64 !== 'string'
    || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.contentBase64) || input.contentBase64.length % 4 !== 0) {
    return reply.code(400).send({ error: 'OCR_REQUEST_INVALID' });
  }
  if (input.contentBase64.length > Math.ceil(MAX_OCR_BYTES / 3) * 4 + 4) return reply.code(413).send({ error: 'OCR_SIZE_INVALID' });
  const bytes = Buffer.from(input.contentBase64, 'base64');
  if (bytes.toString('base64') !== input.contentBase64) return reply.code(400).send({ error: 'OCR_BASE64_INVALID' });
  try {
    return await recognizeDocumentOcr(fileName, input.mimeType, bytes);
  } catch (error) {
    const code = error instanceof Error ? error.message : 'OCR_FAILED';
    const clientErrors = new Set(['OCR_EXTENSION_NOT_ALLOWED','OCR_MIME_MISMATCH','OCR_SIZE_INVALID','OCR_FILE_SIGNATURE_INVALID','OCR_PDF_PAGE_COUNT_UNAVAILABLE','OCR_PDF_TOO_MANY_PAGES']);
    if (clientErrors.has(code)) return reply.code(code === 'OCR_PDF_TOO_MANY_PAGES' ? 413 : 400).send({ error: code });
    request.log.error({ err: error }, 'Document OCR failed');
    return reply.code(503).send({ error: 'OCR_ENGINE_UNAVAILABLE' });
  }
});

app.post('/api/documents/upload', async (request, reply) => {
  const current = actor(request);
  const input = body<{ title: string; category: string; fileName: string; mimeType: string; contentBase64: string; documentId?: string; visibleRoles?: string[]; documentYear?: number; plotNumber?: string; ownerUserId?: string }>(request);
  const auditorUpload = current.roles.includes('AUDITOR') && !canManageDocuments(current);
  const selfApplicationUpload = input.category === 'APPLICATION' && !canManageDocuments(current) &&
    (current.roles.includes('USER_NON_MEMBER') || current.roles.includes('GARDENER_MEMBER'));
  if (auditorUpload) requirePermission(current, 'revision:upload_act');
  else if (!selfApplicationUpload) requirePermission(current, 'docs:write');
  if (auditorUpload) {
    const restriction = auditorDocumentUploadError(input.category, input.documentId);
    if (restriction) return reply.code(403).send({ error: restriction });
  }
  if (!canManageDocuments(current) && !auditorUpload && !selfApplicationUpload) return reply.code(403).send({ error: 'FORBIDDEN_DOCUMENTS_WRITE' });
  if (selfApplicationUpload && (input.documentId || (input.ownerUserId && input.ownerUserId !== current.userId))) return reply.code(403).send({ error: 'APPLICATION_DOCUMENT_OWNER_MISMATCH' });
  const fileName = input.fileName?.split(/[\/]/).pop()?.trim() ?? '';
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  const mimeByExt: Record<string, string> = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', doc: 'application/msword', xls: 'application/vnd.ms-excel' };
  if (!input.title?.trim() || !fileName || !mimeByExt[ext]) return reply.code(400).send({ error: 'DOCUMENT_EXTENSION_NOT_ALLOWED' });
  if (input.mimeType !== mimeByExt[ext]) return reply.code(400).send({ error: 'DOCUMENT_MIME_MISMATCH' });
  if (typeof input.contentBase64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.contentBase64) || input.contentBase64.length % 4 !== 0) return reply.code(400).send({ error: 'DOCUMENT_BASE64_INVALID' });
  const bytes = Buffer.from(input.contentBase64, 'base64');
  if (!bytes.length || bytes.length > 15 * 1024 * 1024 || bytes.toString('base64') !== input.contentBase64) return reply.code(400).send({ error: 'DOCUMENT_SIZE_OR_ENCODING_INVALID' });
  if (!DOCUMENT_CATEGORIES.includes(input.category)) return reply.code(400).send({ error: 'DOCUMENT_CATEGORY_INVALID' });
  if (input.documentYear !== undefined && (!Number.isInteger(input.documentYear) || input.documentYear < 1900 || input.documentYear > 2200)) return reply.code(400).send({ error: 'DOCUMENT_YEAR_INVALID' });
  const plotNumber = input.plotNumber?.trim() || null;
  const ownerUserId = selfApplicationUpload ? current.userId : (input.ownerUserId?.trim() || null);
  if ((plotNumber || ownerUserId) && !PERSONAL_DOCUMENT_CATEGORIES.includes(input.category)) return reply.code(400).send({ error: 'OWNERSHIP_FIELDS_NOT_ALLOWED_FOR_CATEGORY' });
  if (ownerUserId && !await prisma.user.findUnique({ where: { id: ownerUserId }, select: { id: true } })) return reply.code(400).send({ error: 'DOCUMENT_OWNER_NOT_FOUND' });
  if (plotNumber && !await prisma.plot.findUnique({ where: { plotNumber }, select: { id: true } })) return reply.code(400).send({ error: 'DOCUMENT_PLOT_NOT_FOUND' });
  if (selfApplicationUpload && plotNumber && !await prisma.plot.findFirst({ where: { plotNumber, OR: [
    { ownerUserId: current.userId },
    { tenures: { some: { userId: current.userId, validFrom: { lte: new Date() }, OR: [{ validTo: null }, { validTo: { gt: new Date() } }] } } },
  ] }, select: { id: true } })) return reply.code(403).send({ error: 'APPLICATION_PLOT_MISMATCH' });
  if (ownerUserId && plotNumber && !selfApplicationUpload && !await prisma.plotTenure.findFirst({ where: { userId: ownerUserId, plot: { plotNumber }, OR: [{ validTo: null }, { validTo: { gt: new Date() } }] }, select: { id: true } })) return reply.code(400).send({ error: 'DOCUMENT_OWNER_PLOT_MISMATCH' });
  const textPrefix = bytes.subarray(0, Math.min(bytes.length, 8192)).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if ((bytes[0] === 0x4d && bytes[1] === 0x5a) || textPrefix.startsWith('#!') || /^<(?:!doctype\s+html|html\b|script\b|svg\b)/i.test(textPrefix)) return reply.code(400).send({ error: 'DOCUMENT_CONTENT_NOT_ALLOWED' });
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const requestedVisibleRoles = input.visibleRoles ?? ROLE_CODES.filter(role => role !== 'ADMIN' && role !== 'USER_NON_MEMBER');
  const visibleRoles = requestedVisibleRoles.filter((role): role is typeof ROLE_CODES[number] => ROLE_CODES.includes(role as typeof ROLE_CODES[number]) && (role !== 'ADMIN' || current.roles.includes('ADMIN')));
  const driver = storageDriver();
  let createdStoragePath: string | null = null;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const document = input.documentId
        ? await tx.document.findFirst({ where: { id: input.documentId, ...(canManageDocuments(current) ? {} : { category: 'AUDIT_ACT' }) } })
        : await tx.document.create({ data: {
            title: input.title.trim(), category: input.category as never, workflowStatus: 'DRAFT',
            documentYear: input.documentYear ?? new Date().getFullYear(), plotNumber, ownerUserId,
            visibleRoles: selfApplicationUpload ? [] : (visibleRoles.length ? visibleRoles : [...current.roles]),
            searchText: input.title.trim() + ' ' + fileName + ' ' + (plotNumber ?? ''),
          } });
      if (!document) throw new Error('DOCUMENT_NOT_FOUND');
      const latest = await tx.documentVersion.findFirst({ where: { documentId: document.id }, orderBy: { versionNo: 'desc' }, select: { versionNo: true } });
      const versionNo = (latest?.versionNo ?? 0) + 1;
      const versionId = randomUUID();
      const storagePath = driver !== 'db' ? buildDocumentStoragePath({
        documentYear: document.documentYear, category: document.category, plotNumber: document.plotNumber,
        versionId, versionNo, fileName,
      }) : null;
      if (storagePath) {
        await writeStoredDocument(storagePath, bytes);
        createdStoragePath = storagePath;
      }
      const version = await tx.documentVersion.create({ data: {
        id: versionId, documentId: document.id, versionNo,
        s3Key: driver === 's3' ? 's3:' + storagePath : storagePath ? 'fs:' + storagePath : 'db:' + sha256,
        storagePath, uploadedById: current.userId, fileName, mimeType: input.mimeType,
        sizeBytes: bytes.length, sha256, content: driver === 'db' ? new Uint8Array(bytes) : null,
      }, select: { id: true, versionNo: true, fileName: true, mimeType: true, sizeBytes: true, sha256: true, storagePath: true, createdAt: true } });
      await appendAuditLog(tx, { actorId: current.userId, action: 'DOCUMENT_VERSION_UPLOADED', entity: 'DocumentVersion', entityId: version.id, meta: { documentId: document.id, sha256, sizeBytes: bytes.length, category: document.category, storageDriver: driver, storagePath }, ip: request.ip });
      return { documentId: document.id, title: document.title, category: document.category, workflowStatus: document.workflowStatus, version };
    });
    return result;
  } catch (error) {
    if (createdStoragePath) await removeStoredDocument(createdStoragePath).catch(() => undefined);
    throw error;
  }
});

app.patch('/api/documents/:documentId', async (request, reply) => {
  const current = actor(request);
  const { documentId } = request.params as { documentId: string };
  const input = body<{ workflowStatus?: string; title?: string; documentYear?: number | null; plotNumber?: string | null; ownerUserId?: string | null }>(request);
  const accessWhere = await documentAccessWhere(current) as Record<string, unknown>;
  const existing = await prisma.document.findFirst({ where: documentAccessByIdWhere(documentId, accessWhere) });
  if (!existing) return reply.code(404).send({ error: 'DOCUMENT_NOT_FOUND' });
  const auditorCanSee = current.roles.includes('AUDITOR') && AUDIT_DOCUMENT_CATEGORIES.includes(existing.category);
  const metadataKeys = ['title', 'documentYear', 'plotNumber', 'ownerUserId'];
  const hasMetadataChanges = metadataKeys.some(key => Object.prototype.hasOwnProperty.call(input, key));
  const hasWorkflowChange = Object.prototype.hasOwnProperty.call(input, 'workflowStatus');
  if (hasMetadataChanges && !canManageDocuments(current)) {
    return reply.code(403).send({ error: auditorCanSee ? 'AUDITOR_READ_ONLY' : 'FORBIDDEN_DOCUMENTS_MANAGE' });
  }
  if (hasWorkflowChange) {
    if (!canApproveDocuments(current)) return reply.code(403).send({ error: 'DOCUMENT_APPROVAL_REQUIRES_BOARD_AUTHORITY' });
    const targetStatus = String(input.workflowStatus ?? '');
    const isChairman = current.roles.includes('CHAIRMAN');
    if (!isChairman && !['IN_REVIEW', 'APPROVED'].includes(targetStatus)) {
      return reply.code(403).send({ error: 'DOCUMENT_WORKFLOW_STAGE_REQUIRES_CHAIRMAN' });
    }
    if (!DOCUMENT_STATUSES.includes(targetStatus)) return reply.code(400).send({ error: 'DOCUMENT_WORKFLOW_TRANSITION_INVALID' });
    if (targetStatus === 'IN_REVIEW' && !['DRAFT', 'IN_REVIEW'].includes(existing.workflowStatus)) {
      return reply.code(409).send({ error: 'DOCUMENT_APPROVAL_CANNOT_BE_REVOKED_HERE' });
    }
    if (targetStatus === 'APPROVED' && existing.workflowStatus !== 'IN_REVIEW' && existing.workflowStatus !== 'APPROVED') {
      return reply.code(409).send({ error: 'DOCUMENT_MUST_BE_IN_REVIEW_BEFORE_APPROVAL' });
    }
    if (targetStatus === 'SIGNED' && existing.workflowStatus !== 'APPROVED' && existing.workflowStatus !== 'SIGNED') {
      return reply.code(409).send({ error: 'DOCUMENT_MUST_BE_APPROVED_BEFORE_SIGNING' });
    }
    if (targetStatus === 'ARCHIVED' && !['APPROVED', 'SIGNED', 'ARCHIVED'].includes(existing.workflowStatus)) {
      return reply.code(409).send({ error: 'DOCUMENT_MUST_BE_APPROVED_BEFORE_ARCHIVING' });
    }
  }
  if (input.workflowStatus && !DOCUMENT_STATUSES.includes(input.workflowStatus)) return reply.code(400).send({ error: 'DOCUMENT_STATUS_INVALID' });
  if (input.documentYear !== undefined && input.documentYear !== null && (!Number.isInteger(input.documentYear) || input.documentYear < 1900 || input.documentYear > 2200)) return reply.code(400).send({ error: 'DOCUMENT_YEAR_INVALID' });
  const updated = await prisma.document.update({ where: { id: documentId }, data: {
    ...(input.workflowStatus ? { workflowStatus: input.workflowStatus as never } : {}),
    ...(input.title?.trim() ? { title: input.title.trim() } : {}),
    ...(input.documentYear !== undefined ? { documentYear: input.documentYear } : {}),
    ...(input.plotNumber !== undefined ? { plotNumber: input.plotNumber?.trim() || null } : {}),
    ...(input.ownerUserId !== undefined ? { ownerUserId: input.ownerUserId || null } : {}),
  } });
  await appendAuditLog(prisma, { actorId: current.userId, action: hasWorkflowChange ? 'DOCUMENT_WORKFLOW_STATUS_CHANGED' : 'DOCUMENT_METADATA_UPDATED', entity: 'Document', entityId: updated.id, meta: { before: { workflowStatus: existing.workflowStatus, title: existing.title }, after: { workflowStatus: updated.workflowStatus, title: updated.title }, actorRoles: current.roles }, ip: request.ip });
  return updated;
});


app.delete('/api/documents/:documentId', async (request, reply) => {
  const current = actor(request);
  if (!canManageDocuments(current)) return reply.code(403).send({ error: 'FORBIDDEN_DOCUMENTS_MANAGE' });
  const { documentId } = request.params as { documentId: string };
  const existing = await prisma.document.findUnique({ where: { id: documentId }, select: { id: true, title: true, deletedAt: true } });
  if (!existing) return reply.code(404).send({ error: 'DOCUMENT_NOT_FOUND' });
  if (existing.deletedAt) return reply.code(409).send({ error: 'DOCUMENT_ALREADY_ARCHIVED' });
  const updated = await prisma.document.update({ where: { id: documentId }, data: { deletedAt: new Date(), deletedById: current.userId }, select: { id: true, deletedAt: true } });
  await appendAuditLog(prisma, { actorId: current.userId, action: 'DOCUMENT_SOFT_DELETED', entity: 'Document', entityId: documentId, meta: { title: existing.title }, ip: request.ip });
  return updated;
});

app.post('/api/documents/:documentId/restore', async (request, reply) => {
  const current = actor(request);
  if (!canManageDocuments(current)) return reply.code(403).send({ error: 'FORBIDDEN_DOCUMENTS_MANAGE' });
  const { documentId } = request.params as { documentId: string };
  const existing = await prisma.document.findUnique({ where: { id: documentId }, select: { id: true, title: true, deletedAt: true } });
  if (!existing) return reply.code(404).send({ error: 'DOCUMENT_NOT_FOUND' });
  if (!existing.deletedAt) return reply.code(409).send({ error: 'DOCUMENT_NOT_ARCHIVED' });
  const updated = await prisma.document.update({ where: { id: documentId }, data: { deletedAt: null, deletedById: null }, select: { id: true, deletedAt: true } });
  await appendAuditLog(prisma, { actorId: current.userId, action: 'DOCUMENT_RESTORED', entity: 'Document', entityId: documentId, meta: { title: existing.title }, ip: request.ip });
  return updated;
});

app.get('/api/documents/:documentId/presigned-download', async (request, reply) => {
  const current = actor(request);
  requirePermission(current, 'docs:read');
  if (storageDriver() !== 's3') return reply.code(409).send({ error: 'PRESIGNED_DOWNLOAD_REQUIRES_S3' });
  const { documentId } = request.params as { documentId: string };
  const access = await documentAccessWhere(current) as any;
  const document = await prisma.document.findFirst({ where: documentAccessByIdWhere(documentId, access) });
  if (!document) return reply.code(404).send({ error: 'DOCUMENT_NOT_FOUND' });
  const version = await prisma.documentVersion.findFirst({ where: { documentId }, orderBy: { versionNo: 'desc' } });
  if (!version?.storagePath || !version.sha256) return reply.code(404).send({ error: 'DOCUMENT_CONTENT_NOT_FOUND' });
  const expiresSeconds = Math.min(900, Math.max(60, Number(process.env.S3_PRESIGN_TTL_SECONDS || 300)));
  return { url: await createReadPresignedUrl(version.storagePath, expiresSeconds), expiresInSeconds: expiresSeconds, sha256: version.sha256, sizeBytes: version.sizeBytes };
});

app.get('/api/documents/:documentId/download', async (request, reply) => {
  const current = actor(request);
  requirePermission(current, 'docs:read');
  const { documentId } = request.params as { documentId: string };
  const access = await documentAccessWhere(current) as any;
  const document = await prisma.document.findFirst({ where: documentAccessByIdWhere(documentId, access) });
  if (!document) return reply.code(404).send({ error: 'DOCUMENT_NOT_FOUND' });
  const version = await prisma.documentVersion.findFirst({ where: { documentId }, orderBy: { versionNo: 'desc' } });
  if (!version?.fileName || !version.mimeType) return reply.code(404).send({ error: 'DOCUMENT_CONTENT_NOT_FOUND' });
  let bytes: Buffer;
  try {
    if (version.storagePath) bytes = await readStoredDocument(version.storagePath);
    else if (version.content) bytes = Buffer.from(version.content);
    else return reply.code(404).send({ error: 'DOCUMENT_CONTENT_NOT_FOUND' });
  } catch {
    return reply.code(404).send({ error: 'DOCUMENT_STORAGE_FILE_NOT_FOUND' });
  }
  const actualHash = createHash('sha256').update(bytes).digest('hex');
  if (actualHash !== version.sha256 || (version.sizeBytes !== null && bytes.length !== version.sizeBytes)) return reply.code(409).send({ error: 'DOCUMENT_INTEGRITY_CHECK_FAILED' });
  return { fileName: version.fileName, mimeType: version.mimeType, sizeBytes: bytes.length, sha256: actualHash, contentBase64: bytes.toString('base64') };
});




// Integration endpoints are session-protected by the global preHandler and require an explicit permission.
app.get('/api/integrations/status', async (request) => {
  requirePermission(actor(request), 'integrations:manage');
  const configured = (names: string[]) => names.every(name => Boolean(process.env[name]?.trim()));
  const flag = (name: string) => process.env[name] === 'true';
  const cameraSettings = await prisma.publicLandingSection.findUnique({ where: { section: 'gateCameras' }, select: { content: true } });
  const cameraItems = cameraSettings?.content && typeof cameraSettings.content === 'object' && !Array.isArray(cameraSettings.content)
    ? (cameraSettings.content as { items?: Array<{ url?: unknown }> }).items ?? [] : [];
  const cameraConfigured = (id: 'central' | 'fire', envName: string) => {
    const configured = cameraItems.find(item => (item as { id?: string }).id === id && typeof item.url === 'string') as { url?: string } | undefined;
    const candidate = configured?.url ?? process.env[envName];
    if (!candidate || !safePublicHttpsUrl(candidate)) return false;
    try {
      const url = new URL(candidate);
      const allowedOrigin = configuredAppOrigin ? new URL(configuredAppOrigin).origin : '';
      return Boolean(allowedOrigin && url.origin === allowedOrigin && new RegExp('^/cameras/(?:hls|webrtc)/' + id + '(?:/|$)').test(url.pathname));
    } catch { return false; }
  };
  const moduleStatus = (enabled: boolean, required: string[], flagName?: string) => ({
    status: enabled && configured(required) ? 'configured' : 'not_configured',
    enabled,
    missing: [...(!enabled && flagName ? [flagName] : []), ...required.filter(name => !process.env[name]?.trim())],
  });
  return {
    oneC: oneCStatus(),
    kontur: konturStatus(),
    modules: {
      weather: { status: 'configured', enabled: true, provider: 'Open-Meteo', keyRequired: false },
      chat: { status: 'configured', enabled: true, provider: 'internal', keyRequired: false },
      forum: { status: 'configured', enabled: true, provider: 'internal', keyRequired: false },
      livekit: moduleStatus(true, ['LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET', 'LIVEKIT_URL']),
      cameras: {
        status: cameraConfigured('central', 'CAM_CENTRAL_GATE_URL') && cameraConfigured('fire', 'CAM_FIRE_GATE_URL') ? 'configured' : 'not_configured',
        enabled: true,
        central: cameraConfigured('central', 'CAM_CENTRAL_GATE_URL'),
        fire: cameraConfigured('fire', 'CAM_FIRE_GATE_URL'),
        provider: 'MediaMTX / go2rtc',
      },
      max: moduleStatus(flag('MAX_BOT_ENABLED'), ['MAX_BOT_TOKEN', 'MAX_API_BASE_URL', 'MAX_WEBHOOK_SECRET'], 'MAX_BOT_ENABLED'),
      whatsapp: moduleStatus(flag('WHATSAPP_ENABLED'), ['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_WEBHOOK_VERIFY_TOKEN', 'WHATSAPP_APP_SECRET', 'WHATSAPP_API_BASE_URL'], 'WHATSAPP_ENABLED'),
      vk: moduleStatus(flag('VK_BOT_ENABLED'), ['VK_GROUP_TOKEN', 'VK_API_VERSION', 'VK_CALLBACK_SECRET'], 'VK_BOT_ENABLED'),
      telegram: moduleStatus(flag('TELEGRAM_BOT_ENABLED'), ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_WEBHOOK_SECRET', 'TELEGRAM_API_BASE_URL'], 'TELEGRAM_BOT_ENABLED'),
    },
  };
});
app.post('/api/integrations/1c/import', async (request, reply) => {
  const current = actor(request); requirePermission(current, 'integrations:manage');
  const input = body<{ fileName: string; mimeType: string; contentBase64: string; section: 'membershipBudget'|'targetBudget'; periodId: '2024-2025'|'2025-2026'|'2026-2027'; ownerPlots?: number }>(request);
  const fileName = input.fileName?.split(/[\/]/).pop()?.trim() ?? '';
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (!IMPORT_MIME[ext]) return reply.code(400).send({ error: 'IMPORT_EXTENSION_NOT_ALLOWED' });
  if (input.mimeType !== IMPORT_MIME[ext]) return reply.code(400).send({ error: 'IMPORT_MIME_MISMATCH' });
  if (typeof input.contentBase64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.contentBase64) || input.contentBase64.length % 4 !== 0) return reply.code(400).send({ error: 'IMPORT_BASE64_INVALID' });
  const bytes = Buffer.from(input.contentBase64, 'base64');
  if (!bytes.length || bytes.length > MAX_IMPORT_BYTES || bytes.toString('base64') !== input.contentBase64) return reply.code(400).send({ error: 'IMPORT_SIZE_OR_ENCODING_INVALID' });
  if (!['membershipBudget','targetBudget'].includes(input.section) || !['2024-2025','2025-2026','2026-2027'].includes(input.periodId)) return reply.code(400).send({ error: 'IMPORT_BUDGET_TARGET_REQUIRED' });
  const parsed = parseOneCFile(fileName, input.mimeType, bytes);
  if (!parsed.rows.length) return reply.code(422).send({ error: 'IMPORT_NO_BUDGET_ROWS', sha256: parsed.sha256 });
  const meta = { '2024-2025': { months: 12, ownerPlots: input.ownerPlots ?? 267 }, '2025-2026': { months: 12, ownerPlots: input.ownerPlots ?? 267 }, '2026-2027': { months: 17, ownerPlots: input.ownerPlots ?? 267 } }[input.periodId];
  if (!Number.isInteger(meta.ownerPlots) || meta.ownerPlots < 1 || meta.ownerPlots > 10000) return reply.code(400).send({ error: 'IMPORT_OWNER_PLOTS_INVALID' });
  const lines = parsed.rows.map((row, index) => {
    const month = row.monthRub ?? (row.yearRub !== null ? row.yearRub / 12 : row.periodRub !== null ? row.periodRub / meta.months : null);
    const year = row.yearRub ?? (month === null ? null : month * 12);
    const period = row.periodRub ?? (year === null ? month === null ? null : month * meta.months : year * meta.months / 12);
    const planRub = meta.months === 17 ? period : year;
    return { id: 'onec-' + parsed.sha256.slice(0, 12) + '-' + index, label: row.label, planRub, spentRub: null, note: [row.note, row.status].filter(Boolean).join(' · '), monthRub: month, yearRub: year, periodRub: period };
  });
  const periodTotalRub = lines.reduce((sum, line) => sum + (line.planRub ?? 0), 0);
  const yearTotalRub = meta.months === 17 ? periodTotalRub * 12 / 17 : periodTotalRub;
  const monthTotalRub = meta.months === 17 ? periodTotalRub / 17 : yearTotalRub / 12;
  const period = { periodId: input.periodId, label: input.periodId === '2026-2027' ? '01.08.2026–31.12.2027' : input.periodId === '2025-2026' ? '2025–2026 гг.' : '2024–2025 гг.', ownerPlots: meta.ownerPlots, months: meta.months, lines, yearTotalRub, periodTotalRub, monthTotalRub, perPlotYearRub: yearTotalRub / meta.ownerPlots, perPlotPeriodRub: periodTotalRub / meta.ownerPlots };
  const saved = await prisma.$transaction(async tx => {
    const previous = await tx.publicLandingSection.findUnique({ where: { section: input.section }, select: { content: true } });
    const old = previous?.content && typeof previous.content === 'object' && !Array.isArray(previous.content) ? previous.content as Record<string, unknown> : {};
    const periods = old.periods && typeof old.periods === 'object' && !Array.isArray(old.periods) ? old.periods as Record<string, unknown> : {};
    const content = { ...old, periods: { ...periods, [input.periodId]: period } };
    const result = await tx.publicLandingSection.upsert({ where: { section: input.section }, create: { section: input.section, content: content as never, updatedById: current.userId }, update: { content: content as never, updatedById: current.userId } });
    const document = await tx.document.create({ data: { title: fileName + ' — ' + period.label, category: 'BUDGET', documentYear: Number(input.periodId.slice(0, 4)), visibleRoles: [...current.roles], searchText: fileName + ' ' + input.periodId } });
    const version = await createStoredDocumentVersion(tx, document, { fileName, mimeType: input.mimeType, bytes, sha256: parsed.sha256, uploadedById: current.userId, versionNo: 1 });
    await appendAuditLog(tx, { actorId: current.userId, action: 'ONEC_FILE_IMPORTED', entity: 'PublicLandingSection', entityId: input.section, meta: { periodId: input.periodId, sha256: parsed.sha256, fileName, rows: lines.length, documentId: document.id, versionId: version.id }, ip: request.ip });
    return { ...result, documentId: document.id, versionId: version.id };
  });
  return { status: 'imported', section: input.section, periodId: input.periodId, sha256: parsed.sha256, rows: lines.length, content: saved.content };
});
app.post('/api/integrations/1c/sync', async (request) => {
  const current = actor(request); requirePermission(current, 'integrations:manage');
  const result = await syncOneC();
  await appendAuditLog(prisma, { actorId: current.userId, action: 'ONEC_ODATA_SYNC', entity: 'Integration', entityId: '1c', meta: { status: result.status, imported: result.imported }, ip: request.ip });
  return result;
});
app.get('/api/integrations/kontur/reports', async (request) => {
  requirePermission(actor(request), 'integrations:manage');
  return readKonturReports();
});
app.post('/api/integrations/kontur/sync', async (request) => {
  const current = actor(request); requirePermission(current, 'integrations:manage');
  const result = await syncKontur();
  await appendAuditLog(prisma, { actorId: current.userId, action: 'KONTUR_REPORTS_SYNC', entity: 'Integration', entityId: 'kontur', meta: { status: result.status, reports: result.reports.length }, ip: request.ip });
  return result;
});
app.post('/api/integrations/documents/import', async (request, reply) => {
  const current = actor(request); requirePermission(current, 'integrations:manage');
  const input = body<{ fileName: string; mimeType: string; contentBase64: string; title?: string; periodId?: string; category?: 'PROTOCOL'|'TAX_REPORT'|'BUDGET' }>(request);
  const fileName = input.fileName?.split(/[\/]/).pop()?.trim() ?? '';
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  const allowed: Record<string,string> = { ...IMPORT_MIME, pdf:'application/pdf' };
  if (!allowed[ext]) return reply.code(400).send({ error: 'DOCUMENT_EXTENSION_NOT_ALLOWED' });
  if (input.mimeType !== allowed[ext]) return reply.code(400).send({ error: 'DOCUMENT_MIME_MISMATCH' });
  if (typeof input.contentBase64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.contentBase64) || input.contentBase64.length % 4 !== 0) return reply.code(400).send({ error: 'DOCUMENT_BASE64_INVALID' });
  const bytes = Buffer.from(input.contentBase64, 'base64');
  if (!bytes.length || bytes.length > MAX_IMPORT_BYTES || bytes.toString('base64') !== input.contentBase64) return reply.code(400).send({ error: 'DOCUMENT_SIZE_OR_ENCODING_INVALID' });
  if (ext === 'pdf' && bytes.subarray(0, 5).toString('ascii') !== '%PDF-') return reply.code(400).send({ error: 'DOCUMENT_INVALID_PDF' });
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const category = input.category === 'TAX_REPORT' ? 'BUDGET' : input.category ?? (ext === 'pdf' ? 'PROTOCOL' : 'BUDGET');
  const result = await prisma.$transaction(async tx => {
    const document = await tx.document.create({ data: { title: (input.title ?? fileName).trim() + (input.periodId ? ' — ' + input.periodId : ''), category, documentYear: input.periodId && /^\d{4}/.test(input.periodId) ? Number(input.periodId.slice(0, 4)) : new Date().getFullYear(), visibleRoles: [...current.roles], searchText: fileName + ' ' + (input.periodId ?? '') } });
    const version = await createStoredDocumentVersion(tx, document, { fileName, mimeType: input.mimeType, bytes, sha256, uploadedById: current.userId, versionNo: 1 });
    await appendAuditLog(tx, { actorId: current.userId, action: 'INTEGRATION_DOCUMENT_IMPORTED', entity: 'DocumentVersion', entityId: version.id, meta: { documentId: document.id, sha256, sizeBytes: bytes.length, fileName, periodId: input.periodId ?? null }, ip: request.ip });
    return { documentId: document.id, title: document.title, category: document.category, sha256, sizeBytes: bytes.length, uploadedAt: version.createdAt };
  });
  return result;
});
app.post('/api/integrations/kontur/receipts', async (request, reply) => {
  const current = actor(request); requirePermission(current, 'integrations:manage');
  const input = body<{ fileName: string; mimeType: string; contentBase64: string; title?: string; periodId?: string }>(request);
  const fileName = input.fileName?.split(/[\/]/).pop()?.trim() ?? '';
  if (!fileName.toLowerCase().endsWith('.pdf') || input.mimeType !== 'application/pdf') return reply.code(400).send({ error: 'KONTUR_RECEIPT_PDF_REQUIRED' });
  if (typeof input.contentBase64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.contentBase64) || input.contentBase64.length % 4 !== 0) return reply.code(400).send({ error: 'DOCUMENT_BASE64_INVALID' });
  const bytes = Buffer.from(input.contentBase64, 'base64');
  if (!bytes.length || bytes.length > MAX_IMPORT_BYTES || bytes.toString('base64') !== input.contentBase64) return reply.code(400).send({ error: 'DOCUMENT_SIZE_OR_ENCODING_INVALID' });
  if (bytes.subarray(0, 5).toString('ascii') !== '%PDF-') return reply.code(400).send({ error: 'KONTUR_RECEIPT_INVALID_PDF' });
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const result = await prisma.$transaction(async tx => {
    const document = await tx.document.create({ data: { title: (input.title ?? fileName).trim() + (input.periodId ? ' — ' + input.periodId : ''), category: 'BUDGET', documentYear: input.periodId && /^\d{4}/.test(input.periodId) ? Number(input.periodId.slice(0, 4)) : new Date().getFullYear(), visibleRoles: [...current.roles], searchText: fileName } });
    const version = await createStoredDocumentVersion(tx, document, { fileName, mimeType: input.mimeType, bytes, sha256, uploadedById: current.userId, versionNo: 1 });
    await appendAuditLog(tx, { actorId: current.userId, action: 'KONTUR_RECEIPT_UPLOADED', entity: 'DocumentVersion', entityId: version.id, meta: { sha256, sizeBytes: bytes.length }, ip: request.ip });
    return { documentId: document.id, title: document.title, sha256, sizeBytes: bytes.length, uploadedAt: version.createdAt };
  });
  return result;
});

function parsePlotCsv(text:string):string[][]{
 const rows:string[][]=[];let row:string[]=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){const ch=text[i]!;
  if(quoted&&ch==='"'&&text[i+1]==='"'){cell+='"';i++;continue;}
  if(ch==='"'){quoted=!quoted;continue;}
  if(ch===','&&!quoted){row.push(cell);cell='';continue;}
  if((ch==='\\n'||ch==='\\r')&&!quoted){if(ch==='\\r'&&text[i+1]==='\\n')i++;row.push(cell);if(row.some(value=>value.trim()))rows.push(row);row=[];cell='';continue;}
  cell+=ch;
 }
 if(quoted)throw new Error('CSV_UNCLOSED_QUOTE');
 row.push(cell);if(row.some(value=>value.trim()))rows.push(row);
 return rows;
}
function normalizePlotImport(input:unknown){
 if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('PLOT_IMPORT_ROW_INVALID');
 const row=input as Record<string,unknown>;
 const plotNumber=String(row.plot_number??row.plotNumber??'').trim();
 const lineName=String(row.line_name??row.lineName??'').trim()||null;
 const areaRaw=row.area_sqm??row.areaSqm;const areaSqm=areaRaw===''||areaRaw===null||areaRaw===undefined?null:Number(String(areaRaw).replace(',','.'));
 const cadastralNumber=String(row.cadastral_number??row.cadastralNumber??'').trim()||null;
 const status=String(row.status??'UNASSIGNED').trim()||'UNASSIGNED';
 const ownerPhone=String(row.owner_phone??row.ownerPhone??'').trim()||null;
 const ownerFullName=String(row.owner_full_name??row.ownerFullName??'').trim()||null;
 const directRaw=row.direct_power_contract??row.directPowerContract;
 const directPowerContract=directRaw===true||String(directRaw).toLowerCase()==='true'||String(directRaw)==='1'||String(directRaw).toLowerCase()==='да';
 const powerAccount=String(row.power_account??row.powerAccount??'').trim()||null;
 const membershipRaw=row.membership_date??row.membershipDate;
 const membershipDate=membershipRaw?new Date(String(membershipRaw)):null;
 const note=String(row.note??row.boardNote??'').trim()||null;
 const statuses=['OCCUPIED_MEMBER','OCCUPIED_NON_MEMBER','UNASSIGNED','COMMON_LAND','DISPUTED','UNVERIFIED','AVAILABLE','ASSIGNED','RESERVED','INACTIVE'];
 const errors:string[]=[];
 if(!/^\d{1,4}$/.test(plotNumber)||Number(plotNumber)<1||Number(plotNumber)>283)errors.push('plot_number: ожидается номер 1–283');
 if(areaSqm!==null&&(!Number.isFinite(areaSqm)||areaSqm<=0))errors.push('area_sqm: требуется положительное число');
 if(cadastralNumber&&!/^50:\d{2}:\d{7}:\d{3}$/.test(cadastralNumber))errors.push('cadastral_number: неверный формат');
 if(!statuses.includes(status))errors.push('status: неизвестный статус');
 if(ownerPhone&&!/^\\+[1-9]\d{7,14}$/.test(ownerPhone))errors.push('owner_phone: неверный формат телефона');
 if(membershipDate&&Number.isNaN(membershipDate.getTime()))errors.push('membership_date: неверная дата');
 return {plotNumber,lineName,areaSqm,cadastralNumber,status,ownerPhone,ownerFullName,directPowerContract,powerAccount,membershipDate,note,errors};
}
function plotImportOwnershipError(row:ReturnType<typeof normalizePlotImport>,existing:{status:string;ownerPhone:string|null;ownerFullName:string|null;membershipDate:Date|null}|null){
 if(!existing){
  return row.ownerPhone||row.ownerFullName||row.membershipDate||!['UNASSIGNED','COMMON_LAND'].includes(row.status)
   ? 'PLOT_IMPORT_OWNER_REQUIRES_APPROVED_WORKFLOW'
   : null;
 }
 const incomingDate=row.membershipDate?.toISOString().slice(0,10)??null;
 const existingDate=existing.membershipDate?.toISOString().slice(0,10)??null;
 if(row.ownerPhone!==existing.ownerPhone||row.ownerFullName!==existing.ownerFullName||row.status!==existing.status||incomingDate!==existingDate){
  return 'PLOT_IMPORT_OWNERSHIP_CHANGE_REQUIRES_APPROVED_WORKFLOW';
 }
 return null;
}
async function readPlotImportRows(input:{csvText?:string;rows?:unknown[]}){
 if(Array.isArray(input.rows))return input.rows.map(normalizePlotImport);
 if(typeof input.csvText!=='string'||!input.csvText.trim())throw new Error('PLOT_IMPORT_FILE_REQUIRED');
 const parsed=parsePlotCsv(input.csvText.replace(/^\\uFEFF/,''));
 if(!parsed.length)throw new Error('PLOT_IMPORT_FILE_REQUIRED');
 const headers=parsed[0]!.map(value=>value.trim().toLowerCase());
 const required=['plot_number','line_name','area_sqm','cadastral_number','status','owner_phone','owner_full_name','direct_power_contract','power_account','membership_date','note'];
 if(!required.every(key=>headers.includes(key)))throw new Error('PLOT_IMPORT_HEADERS_INVALID');
 return parsed.slice(1).map(values=>normalizePlotImport(Object.fromEntries(headers.map((key,index)=>[key,values[index]??'']))));
}
app.post('/api/plots/import/preview',async(request)=>{
 const current=actor(request);requirePermission(current,'plots:write');
 const rows=await readPlotImportRows(body<{csvText?:string;rows?:unknown[]}>(request));
 const existing=await prisma.plot.findMany({where:{plotNumber:{in:rows.map(row=>row.plotNumber)}},select:{plotNumber:true,lineName:true,areaSqm:true,cadastralNumber:true,status:true,ownerPhone:true,ownerFullName:true,directPowerContract:true,powerAccount:true,membershipDate:true,boardNote:true}});
 const byNumber=new Map(existing.map(row=>[row.plotNumber,row]));
 const errors=rows.flatMap((row,index)=>{
  const validation=row.errors.map(error=>({row:index+2,plotNumber:row.plotNumber,error}));
  const ownership=plotImportOwnershipError(row,byNumber.get(row.plotNumber)??null);
  return ownership?[...validation,{row:index+2,plotNumber:row.plotNumber,error:ownership}]:validation;
 });
 return {
  new:rows.filter(row=>!row.errors.length&&!byNumber.has(row.plotNumber)&&!plotImportOwnershipError(row,null)),
  updated:rows.filter(row=>!row.errors.length&&byNumber.has(row.plotNumber)&&!plotImportOwnershipError(row,byNumber.get(row.plotNumber)!)),
  errors,
 };
});
app.post('/api/plots/import',async(request,reply)=>{
 const current=actor(request);requirePermission(current,'plots:write');
 const rows=await readPlotImportRows(body<{csvText?:string;rows?:unknown[]}>(request));
 const validationErrors=rows.flatMap((row,index)=>row.errors.map(error=>({row:index+2,plotNumber:row.plotNumber,error})));
 if(validationErrors.length)return reply.code(400).send({error:'PLOT_IMPORT_VALIDATION_FAILED',errors:validationErrors});
 let result:{rows:number;created:number;updated:number;linked:number};
 try {
 result=await prisma.$transaction(async tx=>{
  let created=0,updated=0;
  for(const row of rows){
   const existing=await tx.plot.findUnique({where:{plotNumber:row.plotNumber},select:{id:true,ownerUserId:true,ownerPhone:true,ownerFullName:true,status:true,membershipDate:true}});
   const ownershipError=plotImportOwnershipError(row,existing);
   if(ownershipError)throw new Error(ownershipError);
   const data={
    lineName:row.lineName,areaSqm:row.areaSqm,cadastralNumber:row.cadastralNumber,
    status:(existing?.status??row.status) as never,
    ownerPhone:existing?.ownerPhone??null,ownerFullName:existing?.ownerFullName??null,
    directPowerContract:row.directPowerContract,powerAccount:row.powerAccount,
    membershipDate:existing?.membershipDate??null,boardNote:row.note,
    ownerUserId:existing?.ownerUserId??null,
   };
   await tx.plot.upsert({where:{plotNumber:row.plotNumber},create:{plotNumber:row.plotNumber,...data},update:data});
   if(!existing)created++;else updated++;
  }
  await appendAuditLog(tx,{actorId:current.userId,action:'PLOT_REGISTRY_IMPORTED',entity:'PlotRegistry',meta:{rows:rows.length,created,updated,linked:0},ip:request.ip});
  return {rows:rows.length,created,updated,linked:0};
 });
 } catch(error) {
  const code=error instanceof Error?error.message:'PLOT_IMPORT_FAILED';
  if(code==='PLOT_IMPORT_OWNER_REQUIRES_APPROVED_WORKFLOW'||code==='PLOT_IMPORT_OWNERSHIP_CHANGE_REQUIRES_APPROVED_WORKFLOW')return reply.code(409).send({error:code});
  throw error;
 }
 return result;
});

app.get('/api/plots/available',async(request)=>{actor(request);return prisma.plot.findMany({where:{status:'UNASSIGNED'},orderBy:{plotNumber:'asc'},select:{plotNumber:true,lineName:true,areaSqm:true,distributionStage:true}});});

app.get('/api/plots', async (request) => {
  const current = actor(request);
  const canReadAll = canReadAllPlots(current.roles);
  if (!canReadAll) requirePermission(current, 'plots:read_own');
  const rows = await prisma.plot.findMany({
    where: canReadAll ? undefined : { OR: [
      { ownerUserId: current.userId },
      { tenures: { some: { userId: current.userId, OR: [{ validTo: null }, { validTo: { gt: new Date() } }] } } },
    ] },
    select: {
      id: true, plotNumber: true, street: true, lineName: true, areaSotka: true, areaSqm: true,
      status: true, distributionStage:true, cadastralNumber: true, ownerUserId: true, membershipDate: true, exclusionDate: true,
      contributionFactor: true, powerAccount: true, directPowerContract: true,
      ...(canReadAll ? { boardNote: true, ownerPhone: true, ownerFullName: true, owner: { select: { id: true, fullName: true, phone: true } } } : {}),
    },
  });
  return rows.sort((a,b)=>a.plotNumber.localeCompare(b.plotNumber,'ru',{numeric:true,sensitivity:'base'}));
});

app.post('/api/plots/generate-grid', async (request) => {
  const current = actor(request);
  requirePermission(current, 'plots:write');
  return prisma.$transaction(async tx => {
    const result = await tx.plot.createMany({
      data: Array.from({length:283},(_,index)=>({plotNumber:String(index+1),status:'UNASSIGNED' as never})),
      skipDuplicates: true,
    });
    const normalized = await tx.plot.updateMany({
      where:{status:'UNVERIFIED',ownerUserId:null,ownerPhone:null,ownerFullName:null,cadastralNumber:null,lineName:null,areaSqm:null,street:null,powerAccount:null,boardNote:null},
      data:{status:'UNASSIGNED'},
    });
    await appendAuditLog(tx,{actorId:current.userId,action:'PLOT_GRID_GENERATED',entity:'PlotRegistry',entityId:'1-283',meta:{requested:283,created:result.count,emptyCardsNormalized:normalized.count},ip:request.ip});
    return {requested:283,created:result.count,emptyCardsNormalized:normalized.count};
  });
});

app.post('/api/plots/:plotNumber/allocation-application',async(request,reply)=>{
 const current=actor(request);requirePermission(current,'plots:read_own');
 const input=body<{body?:string;consentAccepted?:boolean}>(request);
 if(input.consentAccepted!==true)return reply.code(422).send({error:'PDN_CONSENT_REQUIRED',message:'Для подачи заявления необходимо согласие на обработку персональных данных.'});
 const textValue=input.body?.trim()??'';
 if(!textValue)return reply.code(400).send({error:'PLOT_APPLICATION_TEXT_REQUIRED'});
 const {plotNumber}=request.params as {plotNumber:string};
 return prisma.$transaction(async tx=>{
  const plot=await tx.plot.findUnique({where:{plotNumber},select:{id:true,status:true,distributionStage:true}});
  if(!plot||plot.status!=='UNASSIGNED')return reply.code(409).send({error:'PLOT_NOT_AVAILABLE'});
  const ticket=await tx.ticket.create({data:{authorId:current.userId,subject:'Заявка на свободный участок №'+plotNumber,body:textValue}});
  const consentAt=new Date();
  await tx.user.update({where:{id:current.userId},data:{consentAcceptedAt:consentAt,consentPolicyVersion:'2026-12-v1',consentSource:'plot_allocation_application'}});
  await appendAuditLog(tx,{actorId:current.userId,action:'PDN_CONSENT_GRANTED',entity:'User',entityId:current.userId,meta:{policyVersion:'2026-12-v1',source:'plot_allocation_application'},ip:request.ip});
  await tx.plot.update({where:{id:plot.id},data:{distributionStage:'APPLICATION_SUBMITTED'}});
  await appendAuditLog(tx,{actorId:current.userId,action:'PLOT_ALLOCATION_APPLICATION_SUBMITTED',entity:'Plot',entityId:plot.id,meta:{plotNumber,ticketId:ticket.id},ip:request.ip});
  return {submitted:true,ticketId:ticket.id};
 });
});

app.post('/api/plots/:plotNumber/transfer',async(request,reply)=>{
 const {plotNumber}=request.params as {plotNumber:string};
 try{return await transferUnassignedPlot(prisma,actor(request),plotNumber,body<import('./services/plot-allocation.js').PlotTransferInput>(request),request.ip);}
 catch(error){
  const code=error instanceof Error?error.message:'PLOT_TRANSFER_FAILED';
  const status=code.startsWith('FORBIDDEN:')?403:code==='PDN_CONSENT_REQUIRED'?422:code==='PLOT_NOT_FOUND'?404:code==='PLOT_NOT_UNASSIGNED'||code==='PLOT_TRANSFER_NAME_MISMATCH'||code==='PLOT_TRANSFER_USER_MUST_REGISTER'||code==='MEMBERSHIP_CONFIRMATION_REQUIRED'?409:code==='PLOT_TRANSFER_DATE_INVALID'?422:400;
  const normalizedCode=code.startsWith('FORBIDDEN:')?'FORBIDDEN_'+(code.slice('FORBIDDEN:'.length).replace(/[^A-Za-z0-9]+/g,'_').replace(/^_+|_+$/g,'').toUpperCase()||'ACTION'):code;
  return reply.code(status).send({error:normalizedCode,message:code==='PDN_CONSENT_REQUIRED'?'Для оформления передачи необходимо согласие правообладателя на обработку персональных данных.':code==='PLOT_TRANSFER_USER_MUST_REGISTER'?'Правообладатель должен самостоятельно зарегистрироваться и подтвердить согласие на обработку персональных данных.':code==='MEMBERSHIP_CONFIRMATION_REQUIRED'?'Сначала подтвердите членство отдельной процедурой на основании документов.':code==='PLOT_TRANSFER_NAME_MISMATCH'?'Этот телефон уже связан с другой записью ФИО. Проверь данные перед передачей участка.':undefined});
 }
});

app.post('/api/plots/:plotNumber/confirm-owner', async (request, reply) => {
  const { plotNumber } = request.params as { plotNumber: string };
  try {
    return await confirmExistingPlotOwner(
      prisma,
      actor(request),
      plotNumber,
      body<import('./services/plot-allocation.js').PlotOwnerConfirmationInput>(request),
      request.ip,
    );
  } catch (error) {
    const code = error instanceof Error ? error.message : 'PLOT_OWNER_CONFIRMATION_FAILED';
    const status = code.startsWith('FORBIDDEN:') ? 403
      : code === 'PLOT_NOT_FOUND' ? 404
      : code === 'PLOT_OWNER_ALREADY_LINKED' || code === 'PLOT_OWNER_STATUS_INVALID' || code === 'PLOT_OWNER_TENURE_ALREADY_ACTIVE' ? 409
      : code === 'PDN_CONSENT_REQUIRED' || code === 'PLOT_OWNER_MUST_REGISTER' || code === 'PLOT_TRANSFER_NAME_MISMATCH' || code === 'MEMBERSHIP_CONFIRMATION_REQUIRED' ? 422
      : code === 'PLOT_TRANSFER_DATE_INVALID' ? 422 : 400;
    return reply.code(status).send({ error: code });
  }
});

app.patch('/api/plots/:plotNumber', async (request, reply) => {
  const current = actor(request);
  requirePermission(current, 'plots:write');
  const raw = body<Record<string, unknown>>(request);
  const protectedFields = ['ownerUserId', 'ownerPhone', 'ownerFullName', 'membershipDate', 'exclusionDate', 'distributionStage', 'status', 'consentAccepted'];
  if (protectedFields.some(field => Object.prototype.hasOwnProperty.call(raw, field))) {
    return reply.code(409).send({ error: 'PLOT_CHANGE_REQUIRES_APPROVED_WORKFLOW' });
  }
  const { plotNumber } = request.params as { plotNumber: string };
  const input = raw as {
    lineName?: string | null; street?: string | null; areaSqm?: number | null; cadastralNumber?: string | null;
    contributionFactor?: number; powerAccount?: string | null; directPowerContract?: boolean; boardNote?: string | null;
  };
  if (input.areaSqm !== undefined && input.areaSqm !== null && (!Number.isFinite(input.areaSqm) || input.areaSqm <= 0)) return reply.code(400).send({ error: 'INVALID_PLOT_AREA' });
  if (input.cadastralNumber && !/^50:\\d{2}:\\d{7}:\\d{3}$/.test(input.cadastralNumber)) return reply.code(400).send({ error: 'INVALID_CADASTRAL_NUMBER' });
  if (input.contributionFactor !== undefined && (!Number.isFinite(input.contributionFactor) || input.contributionFactor <= 0 || input.contributionFactor > 100)) return reply.code(400).send({ error: 'INVALID_CONTRIBUTION_FACTOR' });
  const data = {
    ...(input.lineName !== undefined ? { lineName: input.lineName?.trim() || null } : {}),
    ...(input.street !== undefined ? { street: input.street?.trim() || null } : {}),
    ...(input.areaSqm !== undefined ? { areaSqm: input.areaSqm } : {}),
    ...(input.cadastralNumber !== undefined ? { cadastralNumber: input.cadastralNumber?.trim() || null } : {}),
    ...(input.contributionFactor !== undefined ? { contributionFactor: input.contributionFactor } : {}),
    ...(input.powerAccount !== undefined ? { powerAccount: input.powerAccount?.trim() || null } : {}),
    ...(input.directPowerContract !== undefined ? { directPowerContract: input.directPowerContract } : {}),
    ...(input.boardNote !== undefined ? { boardNote: input.boardNote?.trim() || null } : {}),
  };
  return prisma.$transaction(async tx => {
    const existing = await tx.plot.findUnique({ where: { plotNumber }, select: { id: true } });
    if (!existing) return reply.code(404).send({ error: 'PLOT_NOT_FOUND' });
    const saved = await tx.plot.update({ where: { plotNumber }, data });
    await appendAuditLog(tx, { actorId: current.userId, action: 'PLOT_METADATA_UPDATED', entity: 'Plot', entityId: saved.id, meta: { plotNumber, fields: Object.keys(data) }, ip: request.ip });
    return saved;
  });
});

app.post('/api/privacy/consent/revoke',async(request)=>{
 const current=actor(request);
 return prisma.$transaction(async tx=>{
  await tx.user.update({where:{id:current.userId},data:{consentAcceptedAt:null,consentPolicyVersion:null,consentSource:'revoked'}});
  await appendAuditLog(tx,{actorId:current.userId,action:'PDN_CONSENT_REVOKED',entity:'User',entityId:current.userId,meta:{source:'account_privacy_settings'},ip:request.ip});
  return {revoked:true,message:'Отзыв согласия зафиксирован. Обработка, для которой сохраняется иное законное основание, может продолжаться в пределах закона.'};
 });
});

// Separate, versioned consent registry for the SPK «Хорошово-1» only.
// Operator identifiers and contacts come only from protected configuration or the
// administrator-managed profile; source defaults must never activate a legal profile.
type ConsentOperatorKindValue = 'SPK';
async function ensureDefaultSpkConsentConfiguration() {
  const operator = pdnConsentOperatorProfileDefaults(process.env);
  const pdn = pdnOperatorConfig(process.env);
  const profile = await prisma.consentOperatorProfile.upsert({
    where: { operatorKind: 'SPK' },
    create: { operatorKind: 'SPK', ...operator, status: 'DRAFT' },
    // Preserve any administrator-reviewed profile values and ACTIVE/DRAFT status.
    update: {},
  });
  const purposeDefinitions = pdnConsentPurposes(process.env);
  const categories = pdn.dataCategories.split(',').map(value => value.trim()).filter(Boolean);
  const operations = pdn.operations.split(',').map(value => value.trim()).filter(Boolean);
  for (const definition of purposeDefinitions) {
    const purposeText = definition.label;
    const version = profile.policyVersion || '2026-12-v1';
    const purposeData = {
      title: purposeText,
      purpose: purposeText,
      dataCategories: categories,
      operations,
      processingMethods: ['Автоматизированная обработка с использованием информационных систем оператора и его обработчиков; при необходимости — действия уполномоченных лиц.'],
      legalBasis: 'Согласие субъекта персональных данных в случаях, когда оно является самостоятельным правовым основанием (152-ФЗ); обязанности кооператива по ведению реестра и организации деятельности определяются 217-ФЗ и Уставом.',
      recipients: pdn.processors,
      retention: pdn.retention,
      consentTerm: 'До отзыва согласия субъектом либо до достижения цели обработки, если иное не предусмотрено законом.',
      withdrawalMethod: 'Через раздел персональных данных личного кабинета либо письменным обращением оператору по указанному контакту.',
      consentText: 'Я добровольно даю отдельное согласие СПК «Хорошово-1» на обработку персональных данных для цели: ' + purposeText + '. Состав данных, операции, получатели и срок хранения указаны выше. Согласие можно отозвать указанным способом; обработка на иных законных основаниях может продолжаться в пределах закона.',
      status: 'DRAFT' as const,
      simpleElectronicAllowed: false,
    };
    await prisma.consentPurpose.upsert({
      where: { operatorKind_code_version: { operatorKind: 'SPK', code: definition.code, version } },
      create: { operatorKind: 'SPK', code: definition.code, version, ...purposeData },
      // Never overwrite administrator-edited purpose definitions or activate them implicitly.
      update: {},
    });
  }
}
function consentText(value: unknown, max = 4000): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
function validConsentOperatorKind(value: unknown): value is ConsentOperatorKindValue {
  return value === 'SPK';
}

app.get('/api/privacy/consents', async (request, reply) => {
  const current = actor(request);
  const kind = (request.query as { operator?: string } | undefined)?.operator ?? 'SPK';
  if (!validConsentOperatorKind(kind)) return reply.code(400).send({ error: 'INVALID_OPERATOR_KIND' });
  await ensureDefaultSpkConsentConfiguration();
  const [profile, purposes, records] = await Promise.all([
    prisma.consentOperatorProfile.findFirst({ where: { operatorKind: kind, status: 'ACTIVE' } }),
    prisma.consentPurpose.findMany({ where: { operatorKind: kind, status: 'ACTIVE', approvedAt: { not: null } }, orderBy: [{ title: 'asc' }, { version: 'desc' }] }),
    prisma.consentRecord.findMany({ where: { userId: current.userId, operatorKind: kind }, include: { withdrawal: true }, orderBy: { acceptedAt: 'desc' }, take: 100 }),
  ]);
  const configured = isCompletePdnOperatorProfile(profile) && purposes.length > 0;
  const operator = configured && profile ? {
    legalName: profile.legalName, inn: profile.inn, ogrn: profile.ogrn,
    address: profile.address, contact: profile.contact,
    policyVersion: profile.policyVersion, policyUrl: profile.policyUrl,
  } : null;
  return { operatorKind: kind, configured, operator, purposes, records };
});

app.get('/api/admin/privacy/consents', async (request, reply) => {
  if (!requireAdminRole(request, reply)) return;
  const [profiles, purposes] = await Promise.all([
    prisma.consentOperatorProfile.findMany({ orderBy: { operatorKind: 'asc' } }),
    prisma.consentPurpose.findMany({ orderBy: [{ operatorKind: 'asc' }, { createdAt: 'desc' }] }),
  ]);
  return { profiles, purposes };
});

app.put('/api/admin/privacy/consents/operator', async (request, reply) => {
  if (!requireAdminRole(request, reply)) return;
  const input = body<{ operatorKind?: string; legalName?: string; inn?: string; ogrn?: string; address?: string; contact?: string; responsible?: string; responsibleBasis?: string; policyVersion?: string; policyUrl?: string; activate?: boolean; legalReviewConfirmed?: boolean }>(request);
  if (!validConsentOperatorKind(input.operatorKind)) return reply.code(400).send({ error: 'INVALID_OPERATOR_KIND' });
  const existing = await prisma.consentOperatorProfile.findUnique({ where: { operatorKind: input.operatorKind } });
  const defaults = pdnConsentOperatorProfileDefaults({});
  const configured = pdnConsentOperatorProfileDefaults(process.env);
  const data = {
    legalName: consentText(input.legalName, 300) || process.env.PDN_OPERATOR_NAME?.trim() || existing?.legalName || defaults.legalName,
    inn: consentText(input.inn, 12) || process.env.PDN_OPERATOR_INN?.trim() || existing?.inn || defaults.inn,
    ogrn: consentText(input.ogrn, 15) || process.env.PDN_OPERATOR_OGRN?.trim() || existing?.ogrn || defaults.ogrn,
    address: consentText(input.address, 500) || process.env.PDN_OPERATOR_ADDRESS?.trim() || existing?.address || defaults.address,
    contact: consentText(input.contact, 300) || process.env.PDN_OPERATOR_CONTACT?.trim() || existing?.contact || defaults.contact,
    responsible: consentText(input.responsible, 300) || process.env.PDN_RESPONSIBLE?.trim() || existing?.responsible || configured.responsible,
    responsibleBasis: consentText(input.responsibleBasis, 500) || process.env.PDN_RESPONSIBLE_BASIS?.trim() || existing?.responsibleBasis || configured.responsibleBasis,
    policyVersion: consentText(input.policyVersion, 80) || process.env.PDN_OPERATOR_POLICY_VERSION?.trim() || existing?.policyVersion || defaults.policyVersion,
    policyUrl: consentText(input.policyUrl, 500) || process.env.PDN_OPERATOR_POLICY_URL?.trim() || existing?.policyUrl || defaults.policyUrl,
  };
  if (!(data.policyUrl.startsWith('https://') || (data.policyUrl.startsWith('/') && !data.policyUrl.startsWith('//'))) || data.policyUrl.includes('..') || data.policyUrl.includes(' ')) return reply.code(422).send({ error: 'CONSENT_OPERATOR_POLICY_URL_INVALID' });
  const validInn = /^(?:\d{10}|\d{12})$/.test(data.inn);
  const validOgrn = /^(?:\d{13}|\d{15})$/.test(data.ogrn);
  if ((data.inn && !validInn) || (data.ogrn && !validOgrn) || (input.activate === true && (!validInn || !validOgrn))) return reply.code(422).send({ error: 'CONSENT_OPERATOR_REQUISITES_INVALID' });
  if (input.activate === true && input.legalReviewConfirmed !== true) return reply.code(422).send({ error: 'LEGAL_REVIEW_CONFIRMATION_REQUIRED' });
  if (input.activate === true && !isCompletePdnOperatorProfile(data)) return reply.code(422).send({ error: 'CONSENT_OPERATOR_FIELDS_REQUIRED' });
  if (input.activate === true && (data.responsible === defaults.responsible || data.responsibleBasis === defaults.responsibleBasis)) return reply.code(409).send({ error: 'CONSENT_OPERATOR_REVIEW_REQUIRED', message: 'Для активации укажи фактического ответственного и документальное основание его назначения.' });
  if (input.activate === true && input.operatorKind === 'SPK' && /требует документального подтверждения|отдельный акт .*не предоставлен/i.test(data.responsibleBasis)) return reply.code(422).send({ error: 'RESPONSIBLE_APPOINTMENT_BASIS_REQUIRED' });
  const row = await prisma.consentOperatorProfile.upsert({
    where: { operatorKind: input.operatorKind },
    create: { operatorKind: input.operatorKind, ...data, status: input.activate === true ? 'ACTIVE' : 'DRAFT' },
    update: { ...data, status: input.activate === true ? 'ACTIVE' : 'DRAFT' },
  });
  await appendAuditLog(prisma, { actorId: actor(request).userId, action: input.activate ? 'CONSENT_OPERATOR_PROFILE_ACTIVATED' : 'CONSENT_OPERATOR_PROFILE_SAVED', entity: 'ConsentOperatorProfile', entityId: row.id, meta: { operatorKind: row.operatorKind, status: row.status }, ip: request.ip });
  return row;
});

app.post('/api/admin/privacy/consents/purposes', async (request, reply) => {
  if (!requireAdminRole(request, reply)) return;
  const input = body<{ operatorKind?: string; code?: string; version?: string; title?: string; purpose?: string; dataCategories?: string[]; operations?: string[]; legalBasis?: string; recipients?: string; retention?: string; consentTerm?: string; withdrawalMethod?: string; processingMethods?: string[]; consentText?: string }>(request);
  if (!validConsentOperatorKind(input.operatorKind)) return reply.code(400).send({ error: 'INVALID_OPERATOR_KIND' });
  const code = consentText(input.code, 64), version = consentText(input.version, 80);
  const title = consentText(input.title, 200), purpose = consentText(input.purpose, 1000);
  const legalBasis = consentText(input.legalBasis, 1000), recipients = consentText(input.recipients, 1000);
  const retention = consentText(input.retention, 500), consentTerm = consentText(input.consentTerm, 500), withdrawalMethod = consentText(input.withdrawalMethod, 500), consentTextValue = consentText(input.consentText, 8000);
  const dataCategories = Array.isArray(input.dataCategories) ? [...new Set(input.dataCategories.map(x => consentText(x, 120)).filter(Boolean))].slice(0, 30) : [];
  const operations = Array.isArray(input.operations) ? [...new Set(input.operations.map(x => consentText(x, 120)).filter(Boolean))].slice(0, 30) : [];
  const processingMethods = Array.isArray(input.processingMethods) ? [...new Set(input.processingMethods.map(x => consentText(x, 120)).filter(Boolean))].slice(0, 30) : [];
  if (!/^[a-z][a-z0-9_]{1,63}$/.test(code) || !version || !title || !purpose || !legalBasis || !recipients || !retention || !consentTerm || !withdrawalMethod || !consentTextValue || !dataCategories.length || !operations.length || !processingMethods.length) {
    return reply.code(422).send({ error: 'CONSENT_PURPOSE_FIELDS_REQUIRED' });
  }
  const profile = await prisma.consentOperatorProfile.findUnique({ where: { operatorKind: input.operatorKind } });
  if (!profile) return reply.code(409).send({ error: 'CONSENT_OPERATOR_PROFILE_REQUIRED' });
  const row = await prisma.consentPurpose.create({ data: {
    operatorKind: input.operatorKind, code, version, title, purpose, dataCategories, operations, processingMethods,
    legalBasis, recipients, retention, consentTerm, withdrawalMethod, consentText: consentTextValue, status: 'DRAFT',
  } });
  await appendAuditLog(prisma, { actorId: actor(request).userId, action: 'CONSENT_PURPOSE_DRAFT_CREATED', entity: 'ConsentPurpose', entityId: row.id, meta: { operatorKind: row.operatorKind, code: row.code, version: row.version }, ip: request.ip });
  return reply.code(201).send(row);
});

app.post('/api/admin/privacy/consents/purposes/:purposeId/activate', async (request, reply) => {
  if (!requireAdminRole(request, reply)) return;
  const input = body<{ legalReviewConfirmed?: boolean; simpleElectronicAllowed?: boolean }>(request);
  if (input.legalReviewConfirmed !== true) return reply.code(422).send({ error: 'LEGAL_REVIEW_CONFIRMATION_REQUIRED' });
  if (input.simpleElectronicAllowed !== true) return reply.code(422).send({ error: 'SIMPLE_ELECTRONIC_CONSENT_NOT_APPROVED' });
  const { purposeId } = request.params as { purposeId: string };
  const purpose = await prisma.consentPurpose.findUnique({ where: { id: purposeId }, include: { operator: true } });
  if (!purpose) return reply.code(404).send({ error: 'CONSENT_PURPOSE_NOT_FOUND' });
  if (purpose.operator.status !== 'ACTIVE') return reply.code(409).send({ error: 'CONSENT_OPERATOR_NOT_ACTIVE' });
  if ([purpose.title, purpose.purpose, purpose.legalBasis, purpose.recipients, purpose.retention, purpose.consentText].some(value => !value.trim()) || !purpose.dataCategories.length || !purpose.operations.length || !purpose.processingMethods.length || !purpose.consentTerm.trim() || !purpose.withdrawalMethod.trim()) {
    return reply.code(422).send({ error: 'CONSENT_PURPOSE_INCOMPLETE' });
  }
  const row = await prisma.consentPurpose.update({ where: { id: purpose.id }, data: { status: 'ACTIVE', simpleElectronicAllowed: true, approvedById: actor(request).userId, approvedAt: new Date() } });
  await appendAuditLog(prisma, { actorId: actor(request).userId, action: 'CONSENT_PURPOSE_ACTIVATED', entity: 'ConsentPurpose', entityId: row.id, meta: { operatorKind: row.operatorKind, code: row.code, version: row.version }, ip: request.ip });
  return row;
});

app.post('/api/privacy/consents', async (request, reply) => {
  const current = actor(request);
  const input = body<{ operatorKind?: string; purposeId?: string; confirmed?: boolean }>(request);
  if (!validConsentOperatorKind(input.operatorKind) || typeof input.purposeId !== 'string' || input.confirmed !== true) return reply.code(422).send({ error: 'CONSENT_CONFIRMATION_REQUIRED' });
  const purpose = await prisma.consentPurpose.findFirst({ where: { id: input.purposeId, operatorKind: input.operatorKind, status: 'ACTIVE', approvedAt: { not: null }, simpleElectronicAllowed: true, operator: { is: { status: 'ACTIVE' } } }, include: { operator: true } });
  if (!purpose || !isCompletePdnOperatorProfile(purpose.operator)) return reply.code(409).send({ error: 'CONSENT_PURPOSE_NOT_AVAILABLE' });
  const subject = await prisma.user.findUnique({ where: { id: current.userId }, select: { id: true, fullName: true } });
  if (!subject) return reply.code(401).send({ error: 'UNAUTHENTICATED' });
  const snapshot = {
    subject: { userId: subject.id, fullName: subject.fullName },
    operator: { operatorKind: purpose.operator.operatorKind, legalName: purpose.operator.legalName, inn: purpose.operator.inn, ogrn: purpose.operator.ogrn, address: purpose.operator.address, contact: purpose.operator.contact, responsible: purpose.operator.responsible, responsibleBasis: purpose.operator.responsibleBasis, policyVersion: purpose.operator.policyVersion, policyUrl: purpose.operator.policyUrl },
    purpose: { code: purpose.code, version: purpose.version, title: purpose.title, purpose: purpose.purpose, dataCategories: purpose.dataCategories, operations: purpose.operations, processingMethods: purpose.processingMethods, legalBasis: purpose.legalBasis, recipients: purpose.recipients, retention: purpose.retention, consentTerm: purpose.consentTerm, withdrawalMethod: purpose.withdrawalMethod, consentText: purpose.consentText },
  };
  try {
    const row = await prisma.$transaction(async tx => {
      const currentConsent = await tx.consentRecord.findFirst({ where: { userId: current.userId, operatorKind: purpose.operatorKind, purposeCode: purpose.code, purposeVersion: purpose.version, withdrawal: null } });
      if (currentConsent) throw Object.assign(new Error('CONSENT_ALREADY_ACTIVE'), { code: 'CONSENT_ALREADY_ACTIVE' });
      const created = await tx.consentRecord.create({ data: {
        userId: current.userId, operatorKind: purpose.operatorKind, purposeId: purpose.id,
        purposeCode: purpose.code, purposeVersion: purpose.version, evidenceSnapshot: snapshot,
        source: 'personal_cabinet', ip: request.ip,
      }, include: { withdrawal: true } });
      await appendAuditLog(tx, { actorId: current.userId, action: 'PERSONAL_DATA_CONSENT_ACCEPTED', entity: 'ConsentRecord', entityId: created.id, meta: { operatorKind: created.operatorKind, purposeCode: created.purposeCode, purposeVersion: created.purposeVersion }, ip: request.ip });
      return created;
    }, { isolationLevel: 'Serializable' });
    return reply.code(201).send(row);
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    if (code === 'P2002' || code === 'P2034' || code === 'CONSENT_ALREADY_ACTIVE') return reply.code(409).send({ error: 'CONSENT_ALREADY_ACTIVE' });
    throw error;
  }
});

app.post('/api/privacy/consents/:recordId/withdraw', async (request, reply) => {
  const current = actor(request);
  const { recordId } = request.params as { recordId: string };
  const record = await prisma.consentRecord.findFirst({ where: { id: recordId, userId: current.userId }, include: { withdrawal: true } });
  if (!record) return reply.code(404).send({ error: 'CONSENT_RECORD_NOT_FOUND' });
  if (record.withdrawal) return record.withdrawal;
  try {
    const result = await prisma.$transaction(async tx => {
      const created = await tx.consentWithdrawal.create({ data: { consentRecordId: record.id, actorUserId: current.userId, ip: request.ip } });
      await appendAuditLog(tx, { actorId: current.userId, action: 'PERSONAL_DATA_CONSENT_WITHDRAWN', entity: 'ConsentRecord', entityId: record.id, meta: { operatorKind: record.operatorKind, purposeCode: record.purposeCode, purposeVersion: record.purposeVersion }, ip: request.ip });
      return created;
    });
    return reply.code(201).send(result);
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    if (code === 'P2002') {
      const existing = await prisma.consentWithdrawal.findUnique({ where: { consentRecordId: record.id } });
      if (existing) return existing;
    }
    throw error;
  }
});

app.get('/api/public/privacy/operator', async () => {
  const profile = await prisma.consentOperatorProfile.findFirst({
    where: { operatorKind: 'SPK', status: 'ACTIVE' },
    select: { legalName: true, inn: true, ogrn: true, address: true, contact: true, responsible: true, responsibleBasis: true, policyVersion: true, policyUrl: true },
  });
  const configured = isCompletePdnOperatorProfile(profile);
  const operator = configured && profile ? {
    legalName: profile.legalName, inn: profile.inn, ogrn: profile.ogrn,
    address: profile.address, contact: profile.contact,
    policyVersion: profile.policyVersion, policyUrl: profile.policyUrl,
  } : null;
  return { configured, operator };
});

app.get('/api/public/landing',async()=>{
 const defaults=loadPublicLandingDefaults() as Record<string,any>;
 const boundedRead=<T,>(promise:Promise<T>,timeoutMs=5500)=>new Promise<T>((resolve,reject)=>{
  const timer=setTimeout(()=>reject(new Error('PUBLIC_LANDING_READ_TIMEOUT')),timeoutMs);
  promise.then(value=>{clearTimeout(timer);resolve(value);},error=>{clearTimeout(timer);reject(error);});
 });
 const [storedResult,weatherResult,meetingsResult,plotsResult,plotRecordsResult]=await Promise.allSettled([
  boundedRead(prisma.publicLandingSection.findMany({where:{section:{in:[...LANDING_SECTIONS]}},select:{section:true,content:true,updatedAt:true}})),
  boundedRead(getSpkWeatherSafe(),6500),
  boundedRead(prisma.meeting.findMany({where:{startsAt:{gte:new Date()}},orderBy:{startsAt:'asc'},take:10,select:{id:true,title:true,startsAt:true,endsAt:true,form:true}})),
  boundedRead(prisma.plot.count({where:{OR:[{ownerUserId:{not:null}},{ownerPhone:{not:null}},{ownerFullName:{not:null}},{tenures:{some:{OR:[{validTo:null},{validTo:{gt:new Date()}}]}}}]}})),
  boundedRead(prisma.plot.count()),
 ]);
 const stored=storedResult.status==='fulfilled'?storedResult.value:[];
 const content=mergePublicLandingSections(defaults,stored) as Record<string,any>;
 if(!content.organization)content.organization=defaults.organization;
 if(!content.legal)content.legal=defaults.legal;
 if(!content.location)content.location=defaults.location;
 if(!content.territoryStats)content.territoryStats=defaults.territoryStats;
 const plotRecordsCount=plotRecordsResult.status==='fulfilled'?plotRecordsResult.value:0;
 const plotsWithRights=plotsResult.status==='fulfilled'?plotsResult.value:267;
 // Until the private register contains all 283 records, show the published baseline
 // rather than converting the 16 UNASSIGNED placeholders into missing rights.
 const registryComplete=plotRecordsCount>=283&&plotsWithRights>=267;
 const withRights=267;
 const publicLanding=sanitizePublicLandingContent(content);
 const publicContent=publicLanding.content as Record<string,any>;
 // These read-only public facts are deliberately bundled outside editable DB sections.
 Object.assign(publicContent,{
  organization:defaults.organization,legal:defaults.legal,location:defaults.location,
  territoryStats:defaults.territoryStats,accountingSummaryGirBo:defaults.accountingSummaryGirBo,
  accountingNote:defaults.accountingNote,contributionsPolicy:defaults.contributionsPolicy,
 });
 const budgetPeriod={membership:publicContent.membershipBudget?.periods??{},target:publicContent.targetBudget?.periods??{}};
 const budgetTotals=publicLanding.budgetTotals;
 const published=publicLanding.published;
 const sectionItems=(section:string)=>Array.isArray(publicContent[section]?.items)?publicContent[section].items:[];
 const meetings=meetingsResult.status==='fulfilled'?meetingsResult.value:[];
 return {
  content:publicContent,
  budget:publicContent.membershipBudget??null,targetBudget:publicContent.targetBudget??null,budgetTotals,budgetPeriod,published,
  announcements:sectionItems('announcements'),infrastructure:sectionItems('infrastructure'),
  documents:sectionItems('documents').filter((document:any)=>document.isPublic===true),
  localHelpers:sectionItems('localHelpers'),contacts:sectionItems('contacts'),
  contributionsPolicy:defaults.contributionsPolicy,charterSummary:defaults.charterSummary,
  weather:weatherResult.status==='fulfilled'?weatherResult.value:null,
  meetings:meetings.map(meeting=>({...meeting,title:sanitizePublicText(meeting.title)||'Собрание кооператива'})),
  plotStats:{total:283,withRights,withoutRights:283-withRights,registryComplete,recordsInDatabase:plotRecordsCount},
  messengerBots:getMessengerBotPublicConfig(),
 };
});
app.get('/api/portal/gate-cameras', async (request) => {
  const current = actor(request);
  requirePermission(current, 'calls:join');
  const saved = await prisma.publicLandingSection.findUnique({ where: { section: 'gateCameras' }, select: { content: true } });
  const settings = portalGateCameraSettings(saved?.content);
  let allowedOrigin = '';
  try { allowedOrigin = new URL(configuredAppOrigin).origin; } catch { /* no configured public origin: fail closed */ }
  const items = settings.items.filter(item => {
    try {
      const url = new URL(item.url);
      if (!allowedOrigin || url.origin !== allowedOrigin) return false;
      return item.mode === 'hls'
        ? /^\/cameras\/hls\/(?:central|fire)(?:\/|$)/.test(url.pathname)
        : item.mode === 'webrtc' && /^\/cameras\/webrtc\/(?:central|fire)(?:\/|$)/.test(url.pathname);
    } catch { return false; }
  });
  return { items };
});

app.get('/api/internal/mediamtx-gateway-auth', async (request, reply) => {
  const current = actor(request);
  requirePermission(current, 'calls:join');
  const originalUri = request.headers['x-forwarded-uri'] ?? request.headers['x-original-uri'];
  const uri = typeof originalUri === 'string' ? (originalUri.split('?')[0] ?? '') : '';
  const match = /^\/cameras\/(hls|webrtc)\/(central|fire)(?:\/|$)/.exec(uri);
  if (!match) return reply.code(403).send({ error: 'MEDIA_CAMERA_PATH_FORBIDDEN' });
  const secret = process.env.JWT_SECRET?.trim() ?? '';
  try {
    const issued = issueMediaMtxToken(secret, current.userId, match[2]! as 'central' | 'fire');
    return reply.header('X-Media-Token', issued.token).header('Cache-Control', 'no-store').code(204).send();
  } catch {
    return reply.code(503).send({ error: 'MEDIA_AUTH_NOT_CONFIGURED' });
  }
});

app.post('/api/internal/mediamtx-auth', async (request, reply) => {
  const input = body<{ token?: unknown; action?: unknown; path?: unknown; protocol?: unknown }>(request);
  const result = verifyMediaMtxRequest(process.env.JWT_SECRET?.trim() ?? '', input);
  if (!result.ok) return reply.code(401).send({ error: 'MEDIA_ACCESS_DENIED' });
  return reply.send({ expireAt: result.expiresAt });
});
app.get('/api/portal/summary', async (request) => {
 const current=actor(request); requirePermission(current,'meetings:read');
 const [meetings,plotsWithRights,announcements,recordsInDatabase]=await Promise.all([
  prisma.meeting.findMany({orderBy:{startsAt:'desc'},take:20,select:{id:true,title:true,startsAt:true,endsAt:true,form:true,agendaItems:{orderBy:{orderNo:'asc'},select:{id:true,orderNo:true,question:true,ballots:{select:{choice:true}}}}}}),
  prisma.plot.count({where:{OR:[{ownerUserId:{not:null}},{ownerPhone:{not:null}},{ownerFullName:{not:null}},{tenures:{some:{OR:[{validTo:null},{validTo:{gt:new Date()}}]}}}]}}),
  prisma.publicLandingSection.findUnique({where:{section:'announcements'},select:{content:true,updatedAt:true}}),
  prisma.plot.count(),
 ]);
 const rawNews=announcements?.content&&typeof announcements.content==='object'&&!Array.isArray(announcements.content)?(announcements.content as {items?:unknown}).items:[];
 const withRights=Math.min(283,plotsWithRights);
 return {
  meetings:meetings.map(meeting=>({id:meeting.id,title:meeting.title,startsAt:meeting.startsAt,endsAt:meeting.endsAt,form:meeting.form,agendaItems:meeting.agendaItems.map(item=>{const counts={FOR:0,AGAINST:0,ABSTAIN:0};for(const ballot of item.ballots)counts[ballot.choice]+=1;return{id:item.id,orderNo:item.orderNo,question:item.question,counts,total:item.ballots.length};})})),
  plotStats:{total:283,withRights,withoutRights:Math.max(0,283-withRights),recordsInDatabase},
  news:Array.isArray(rawNews)?rawNews:[],
  modules:{meetings:true,voting:true,news:Boolean(announcements),documents:true,chat:true,forum:true,payments:Boolean(process.env.ACQUIRING_PROVIDER),livekit:Boolean(process.env.LIVEKIT_API_KEY&&process.env.LIVEKIT_API_SECRET)},
  updatedAt:announcements?.updatedAt??null,
 };
});
app.patch('/api/admin/landing/:section',async(request,reply)=>{const current=actor(request);const {section}=request.params as {section:string};
 if(!LANDING_SECTIONS.includes(section as (typeof LANDING_SECTIONS)[number]))return reply.code(404).send({error:'LANDING_SECTION_NOT_FOUND'});
 if(!canEditLandingSection(current.roles,section))return reply.code(403).send({error:'FORBIDDEN_LANDING_SECTION'});
 const content=validateLandingSectionPayload(section,body<{content?:unknown}>(request).content);
 return savePublicLandingSection(prisma,{actorId:current.userId,role:current.activeRole,roles:current.roles,section,content,ip:request.ip});});
registerWeatherRoutes(app);
registerMcpRoute(app, { prisma });
app.post('/api/public/ai/assistant', async (request, reply) => {
  const retryAfter = publicAssistantRateLimiter.consume('public-ai:' + request.ip, { limit: 12, windowMs: 10 * 60 * 1000 });
  if (retryAfter !== null) {
    reply.header('Retry-After', String(retryAfter));
    return reply.code(429).send({ status: 'rate_limited', message: 'Слишком много вопросов за короткое время. Попробуй немного позже.' });
  }
  const input = body<{ message?: string }>(request);
  const question = typeof input.message === 'string' ? input.message.trim() : '';
  if (!question || question.length > 4000) return reply.code(400).send({ status: 'invalid_request', message: 'Напиши вопрос длиной до 4000 символов.' });
  if (!assistantProviderStatus().enabled) {
    return { status: 'not_configured', message: 'ИИ-помощник пока не подключён. Администратору СПК нужно настроить хотя бы один ИИ-провайдер; остальные разделы портала работают независимо.' };
  }
  try {
    const [announcementRow, meetings] = await Promise.all([
      prisma.publicLandingSection.findUnique({ where: { section: 'announcements' }, select: { content: true, updatedAt: true } }),
      prisma.meeting.findMany({ where: { startsAt: { gte: new Date() } }, orderBy: { startsAt: 'asc' }, take: 10, select: { title: true, startsAt: true, endsAt: true, form: true } }),
    ]);
    const rawItems = announcementRow?.content && typeof announcementRow.content === 'object' && !Array.isArray(announcementRow.content)
      ? (announcementRow.content as { items?: unknown }).items : [];
    const announcements = Array.isArray(rawItems) ? rawItems.slice(0, 10).map((item: any) => ({
      title: sanitizePublicText(String(item?.title ?? '')).slice(0, 180),
      body: sanitizePublicText(String(item?.body ?? '')).slice(0, 600),
      publishedAt: String(item?.publishedAt ?? ''),
    })).filter(item => item.title || item.body) : [];
    const publicContext = [
      'Реквизиты и контактные сведения СПК не подставляются из исходного кода; используй только подтверждённые публичные документы, переданные в контекст.',
      'Объявления (публичные): ' + JSON.stringify(announcements),
      'Ближайшие опубликованные собрания: ' + JSON.stringify(meetings.map(item => ({ title: sanitizePublicText(item.title), startsAt: item.startsAt.toISOString(), endsAt: item.endsAt?.toISOString() ?? null, form: item.form }))),
      'Нормативный контекст: Федеральный закон № 217-ФЗ и действующий Устав СПК. Не называй номера статей и сроки, если они не подтверждены конкретным текстом закона или Устава.',
      'Объявления и собрания актуальны на дату ответа; если список пуст, сообщи, что сведения пока не опубликованы.',
    ].join('\n');
    const result = await answerAssistant({ provider: 'auto', message: question, context: publicContext });
    return { status: result.provider === 'unavailable' ? 'unavailable' : 'ok', ...result };
  } catch (error) {
    const code = error instanceof Error ? error.message : 'ASSISTANT_ERROR';
    const status = code === 'ASSISTANT_PERSONAL_DATA_BLOCKED' ? 422 : code === 'ASSISTANT_MESSAGE_INVALID' ? 400 : code === 'ASSISTANT_RATE_LIMITED' ? 429 : 503;
    const message = code === 'ASSISTANT_PERSONAL_DATA_BLOCKED'
      ? 'Не отправляй в ИИ-помощник телефоны, адреса, email, паспортные и другие персональные данные.'
      : code === 'ASSISTANT_MESSAGE_INVALID'
        ? 'Проверь текст вопроса и повтори отправку.'
        : code === 'ASSISTANT_RATE_LIMITED'
        ? 'ИИ-сервис временно ограничил запросы. Попробуй немного позже.'
        : 'ИИ-помощник временно не получил ответ. Попробуй немного позже.';
    return reply.code(status).send({ status: 'error', message });
  }
});
app.post('/api/public/calls/guest-access', async (request, reply) => {
  const retryAfter = publicGuestCallRateLimiter.consume('guest-call:' + request.ip, { limit: 5, windowMs: 10 * 60 * 1000 });
  if (retryAfter !== null) {
    reply.header('Retry-After', String(retryAfter));
    return reply.code(429).send({ error: 'GUEST_CALL_RATE_LIMIT', retryAfterSeconds: retryAfter });
  }
  const input = body<{ roomCode?: string; captcha?: { token?: string; answer?: string; response?: string } }>(request);
  let captchaOk = false;
  try { captchaOk = await verifyCaptcha(input.captcha ?? {}, request.ip); }
  catch { return reply.code(503).send({ error: 'CAPTCHA_CONFIGURATION_INVALID' }); }
  if (!captchaOk) return reply.code(400).send({ error: 'CAPTCHA_INVALID' });
  try { return await issueGuestCallAccess({ roomCode: input.roomCode }); }
  catch (error) {
    const code = error instanceof Error ? error.message : 'GUEST_CALL_ACCESS_FAILED';
    if (code === 'LIVEKIT_CONFIGURATION_MISSING') return reply.code(503).send({ error: code, message: 'Медиасервер временно недоступен.' });
    if (code === 'INVALID_PUBLIC_ROOM_CODE') return reply.code(400).send({ error: code });
    request.log.error({ err: error, requestId: request.id }, 'Public guest call token issuance failed');
    return reply.code(503).send({ error: 'GUEST_CALL_ACCESS_UNAVAILABLE' });
  }
});
app.get('/api/calls/status', async (request) => {
  const current = actor(request);
  requirePermission(current, 'calls:join');
  try {
    await checkLiveKitConnection();
    return { status: 'ready', message: 'Медиасервер LiveKit доступен.' };
  } catch (error) {
    const code = error instanceof Error ? error.message : 'LIVEKIT_SERVICE_UNAVAILABLE';
    if (code === 'LIVEKIT_CONFIGURATION_MISSING') return { status: 'not_configured', message: 'Ключи или URL LiveKit не заданы на сервере.' };
    if (code === 'LIVEKIT_API_SECRET_TOO_SHORT' || code === 'LIVEKIT_URL_INVALID') return { status: 'invalid_configuration', message: 'Настройки LiveKit некорректны. Администратору нужно проверить конфигурацию.' };
    return { status: 'unavailable', message: 'LiveKit не отвечает на проверку соединения. Попробуй позже.' };
  }
});

app.post('/api/calls/access', async (request) => {
  try {
    return await issueCallAccess(prisma, actor(request), body<{ kind: 'CHAT' | 'MEETING'; channelSlug?: string; conversationId?: string; meetingId?: string }>(request), request.ip);
  } catch (error) {
    if (error instanceof Error && error.message === 'LIVEKIT_CONFIGURATION_MISSING') return { status: 'not_configured', message: 'Живая медиасвязь пока не настроена на сервере. Расписание встреч и ссылка-приглашение доступны.' };
    throw error;
  }
});
app.post('/api/claims/preview', async (request) => previewClaimDocument(prisma, actor(request), body<import('@spk/contracts').ClaimDocumentInput>(request)));
app.post('/api/claims/send', async (request) => {
  const input = body<import('@spk/contracts').ClaimDocumentInput & { channel: import('@spk/contracts').ClaimDeliveryChannel }>(request);
  return sendClaimDocument(prisma, actor(request), input, request.ip);
});
app.get('/api/claims/history', async (request) => listClaimHistory(prisma, actor(request)));
app.get('/api/claims/recipients', async (request) => {
  const current = actor(request);
  requirePermission(current, 'claims:manage');
  const users = await prisma.user.findMany({
    where: { roles: { some: { role: { in: ['GARDENER_MEMBER', 'USER_NON_MEMBER'] } } } },
    select: { id: true, fullName: true, phone: true, email: true, roles: { select: { role: true } } },
    orderBy: { fullName: 'asc' }, take: 2000,
  });
  return users.map(user => ({
    id: user.id, fullName: user.fullName, phone: user.phone, email: user.email,
    recipientStatus: user.roles.some(role => role.role === 'GARDENER_MEMBER') ? 'SPK_MEMBER' : 'NON_MEMBER_RIGHTHOLDER',
  }));
});

app.post('/api/calls/recordings/start', async (request) => startCallRecording(prisma, actor(request), body<{ meetingId: string; recordingConsent?: boolean }>(request), request.ip));
app.post('/api/calls/recordings/stop', async (request) => stopCallRecording(prisma, actor(request), body<{ meetingId: string; egressId: string }>(request), request.ip));


app.get('/api/payments/:paymentId/status', async (request) => {
  const { paymentId } = request.params as { paymentId: string };
  const payment = await prisma.payment.findUnique({ where: { id: paymentId }, select: { id: true, status: true, amountRub: true, plotNumber: true, fiscalReceiptId: true, fiscalUrl: true } });
  if (!payment) throw new Error('PAYMENT_NOT_FOUND');
  const current = actor(request);
  const ownsPlot = payment.plotNumber ? await prisma.plot.findFirst({ where: { plotNumber: payment.plotNumber, tenures: { some: { userId: current.userId, validTo: null } } }, select: { id: true } }) : null;
  if (!canReadPaymentStatus(current.roles, Boolean(ownsPlot))) throw new Error('FORBIDDEN');
  return payment;
});
app.post('/api/payments/receipts', async (request) => {
  const input = body<{ amountRub: string; method: 'GOST_QR_RECEIPT'|'CARD'|'SBP'|'SBER_PAY'|'T_PAY'|'MIR_PAY'; idempotencyKey: string; plotNumber: string; chargeId: string; purposeKind: 'MEMBERSHIP_FEE'|'TARGET_FEE'|'ELECTRICITY'; payerName?: string }>(request);
  return createPaymentReceipt(prisma, actor(request), input, request.ip);
});
app.post('/api/payments/bank-statement/rshb/import', async (request) => {
  const input = body<{ fileText: string }>(request);
  if (typeof input.fileText !== 'string' || !input.fileText.trim()) throw new Error('BANK_STATEMENT_REQUIRED');
  return importRshb1CClientBankExchange(prisma, actor(request), input.fileText, request.ip);
});
app.get('/api/payments/provider/webhook', async (request, reply) => {
  const rawBody = new URLSearchParams(request.query as Record<string, string>).toString();
  try { return await applyAcquiringWebhook(prisma, null, request.headers, rawBody, request.ip); }
  catch (error) { const message = error instanceof Error ? error.message : 'WEBHOOK_REJECTED'; return reply.code(message === 'ACQUIRING_PROVIDER_NOT_CONFIGURED' ? 503 : 400).send({ error: message }); }
});
app.post('/api/payments/provider/webhook', async (request, reply) => {
  const rawBody = (request as FastifyRequest & { rawBody?: string }).rawBody;
  if (!rawBody) return reply.code(400).send({ error: 'RAW_WEBHOOK_BODY_REQUIRED' });
  try { return await applyAcquiringWebhook(prisma, null, request.headers, rawBody, request.ip); }
  catch (error) {
    const message = error instanceof Error ? error.message : 'WEBHOOK_REJECTED';
    return reply.code(message === 'ACQUIRING_PROVIDER_NOT_CONFIGURED' ? 503 : 400).send({ error: message });
  }
});
app.post('/api/payments/:paymentId/confirm-manual', async (request) => {
  const { paymentId } = request.params as { paymentId: string };
  return confirmManualPayment(prisma, actor(request), paymentId, body<{ fiscalReceiptId?: string; fiscalUrl?: string }>(request), request.ip);
});
app.post('/api/meetings', async (request) => {
  const current = actor(request);
  requirePermission(current, 'meetings:manage');
  const input = body<{ title: string; form: 'IN_PERSON' | 'HYBRID' | 'ABSENTEE'; startsAt: string; endsAt: string; protocolDueAt?: string; noticeSentAt?: string; isExtraordinary?: boolean; agendaQuestions?: string[] }>(request);
  const startsAt = dateValue(input.startsAt);
  const endsAt = dateValue(input.endsAt);
  const protocolDueAt = dateValue(input.protocolDueAt) ?? new Date((endsAt?.getTime() ?? Date.now()) + 30 * 86400000);
  const noticeSentAt = dateValue(input.noticeSentAt) ?? new Date();
  if (!input.title?.trim() || !startsAt || !endsAt || startsAt >= endsAt || !['IN_PERSON', 'HYBRID', 'ABSENTEE'].includes(input.form)) throw new Error('INVALID_MEETING_DATA');
  const questions = (input.agendaQuestions ?? []).map(value => value.trim()).filter(Boolean);
  return prisma.$transaction(async tx => {
    const meeting = await tx.meeting.create({ data: {
      title: input.title.trim(), form: input.form as never, startsAt, endsAt, protocolDueAt, noticeSentAt,
      isExtraordinary: input.isExtraordinary === true,
      agendaItems: { create: questions.map((question, index) => ({ orderNo: index + 1, question })) },
    }, include: { agendaItems: { orderBy: { orderNo: 'asc' } } } });
    await appendAuditLog(tx, { actorId: current.userId, action: 'MEETING_CREATED', entity: 'Meeting', entityId: meeting.id, meta: { title: meeting.title, agendaCount: questions.length }, ip: request.ip });
    return meeting;
  });
});
app.patch('/api/meetings/:meetingId', async (request) => {
  const current = actor(request);
  requirePermission(current, 'meetings:manage');
  const { meetingId } = request.params as { meetingId: string };
  const input = body<{ title: string; form: 'IN_PERSON' | 'HYBRID' | 'ABSENTEE'; startsAt: string; endsAt: string; protocolDueAt?: string; noticeSentAt?: string; isExtraordinary?: boolean; agendaQuestions?: string[] }>(request);
  const startsAt = dateValue(input.startsAt);
  const endsAt = dateValue(input.endsAt);
  const protocolDueAt = dateValue(input.protocolDueAt) ?? new Date((endsAt?.getTime() ?? Date.now()) + 30 * 86400000);
  const noticeSentAt = dateValue(input.noticeSentAt) ?? new Date();
  if (!input.title?.trim() || !startsAt || !endsAt || startsAt >= endsAt || !['IN_PERSON', 'HYBRID', 'ABSENTEE'].includes(input.form)) throw new Error('INVALID_MEETING_DATA');
  const questions = (input.agendaQuestions ?? []).map(value => value.trim()).filter(Boolean);
  return prisma.$transaction(async tx => {
    const existing = await tx.meeting.findUnique({ where: { id: meetingId }, select: { id: true } });
    if (!existing) throw new Error('MEETING_NOT_FOUND');
    const ballots = await tx.ballot.count({ where: { agendaItem: { meetingId } } });
    if (ballots > 0) throw new Error('MEETING_HAS_BALLOTS');
    await tx.agendaItem.deleteMany({ where: { meetingId } });
    const meeting = await tx.meeting.update({ where: { id: meetingId }, data: {
      title: input.title.trim(), form: input.form as never, startsAt, endsAt, protocolDueAt, noticeSentAt,
      isExtraordinary: input.isExtraordinary === true,
      agendaItems: { create: questions.map((question, index) => ({ orderNo: index + 1, question })) },
    }, include: { agendaItems: { orderBy: { orderNo: 'asc' } } } });
    await appendAuditLog(tx, { actorId: current.userId, action: 'MEETING_UPDATED', entity: 'Meeting', entityId: meeting.id, meta: { title: meeting.title, agendaCount: questions.length }, ip: request.ip });
    return meeting;
  });
});
app.get('/api/meetings', async (request) => {
  const current = actor(request);
  requirePermission(current, 'meetings:read');
  const meetings = await prisma.meeting.findMany({
    orderBy: { startsAt: 'desc' }, take: 50,
    include: { agendaItems: { orderBy: { orderNo: 'asc' }, include: { ballots: { select: { choice: true, voterId: true } } } } },
  });
  return Promise.all(meetings.map(async meeting => {
    const eligibleVoters = await prisma.meetingEligibilitySnapshot.count({ where: { meetingId: meeting.id, canVote: true } });
    const agendaItems = meeting.agendaItems.map(item => {
      const counts = { FOR: 0, AGAINST: 0, ABSTAIN: 0 };
      for (const ballot of item.ballots) counts[ballot.choice] += 1;
      const total = item.ballots.length;
      return { id: item.id, orderNo: item.orderNo, question: item.question, counts, total, hasVoted: item.ballots.some(ballot => ballot.voterId === current.userId), quorumReached: eligibleVoters > 0 && total > eligibleVoters / 2 };
    });
    return { id: meeting.id, title: meeting.title, startsAt: meeting.startsAt, endsAt: meeting.endsAt, form: meeting.form, eligibleVoters, agendaItems };
  }));
});

app.get('/api/meetings/:meetingId/protocol-draft', async (request) => {
  const { meetingId } = request.params as { meetingId: string };
  return generateMeetingProtocolDraft(prisma, actor(request), meetingId);
});
app.post('/api/meetings/:meetingId/agenda-notices/queue', async (request) => {
  const queue: AgendaNoticeQueue = { enqueue: async (item) => { await deliverAgendaNotice(prisma, item); } };
  const { meetingId } = request.params as { meetingId: string };
  return queueMeetingAgendaNotice(prisma, actor(request), meetingId, queue, request.ip);
});

app.get('/api/meetings/:meetingId/agenda/:agendaItemId/results', async (request) => {
  const current = actor(request);
  requirePermission(current, 'meetings:read');
  const { meetingId, agendaItemId } = request.params as { meetingId: string; agendaItemId: string };
  const agenda = await prisma.agendaItem.findFirst({ where: { id: agendaItemId, meetingId }, select: { id: true } });
  if (!agenda) throw new Error('AGENDA_ITEM_NOT_FOUND');
  const [eligibleVoters, ballots] = await Promise.all([
    prisma.meetingEligibilitySnapshot.count({ where: { meetingId, canVote: true } }),
    prisma.ballot.findMany({ where: { agendaItemId }, select: { choice: true } }),
  ]);
  const counts = { FOR: 0, AGAINST: 0, ABSTAIN: 0 };
  for (const ballot of ballots) counts[ballot.choice] += 1;
  return { meetingId, agendaItemId, eligibleVoters, ballotsCast: ballots.length, quorumReached: eligibleVoters > 0 && ballots.length > eligibleVoters / 2, counts, total: ballots.length };
});

app.post('/api/meetings/:meetingId/agenda/:agendaItemId/ballots', async (request, reply) => {
  const current = actor(request);
  requirePermission(current, 'meetings:vote');
  const { meetingId, agendaItemId } = request.params as { meetingId: string; agendaItemId: string };
  const input = body<{ choice: 'FOR' | 'AGAINST' | 'ABSTAIN' }>(request);
  if (!['FOR', 'AGAINST', 'ABSTAIN'].includes(input.choice)) return reply.code(400).send({ error: 'INVALID_BALLOT_CHOICE' });
  try {
    return await prisma.$transaction(async (tx) => {
      const agenda = await tx.agendaItem.findFirst({ where: { id: agendaItemId, meetingId }, select: { id: true } });
      if (!agenda) throw new Error('AGENDA_ITEM_NOT_FOUND');
      const [snapshot, membership, existing] = await Promise.all([
        tx.meetingEligibilitySnapshot.findUnique({ where: { meetingId_userId: { meetingId, userId: current.userId } }, select: { canVote: true } }),
        tx.cooperativeMembership.findFirst({ where: { userId: current.userId, status: 'ACTIVE' }, select: { id: true, entryObligationsCleared: true } }),
        tx.ballot.findUnique({ where: { agendaItemId_voterId: { agendaItemId, voterId: current.userId } }, select: { id: true } }),
      ]);
      if (!snapshot || snapshot.canVote !== true) throw new Error('VOTING_SNAPSHOT_REQUIRED');
      if (!membership) throw new Error('ACTIVE_MEMBERSHIP_REQUIRED');
      if (!membership.entryObligationsCleared) throw new Error('ENTRY_OBLIGATIONS_NOT_CLEARED');
      if (existing) throw new Error('ONE_MEMBER_ONE_VOTE');
      const ballot = await tx.ballot.create({ data: { agendaItemId, voterId: current.userId, choice: input.choice } });
      await appendAuditLog(tx, { actorId: current.userId, action: 'MEETING_BALLOT_CAST', entity: 'Ballot', entityId: ballot.id, meta: { meetingId, agendaItemId, choice: input.choice }, ip: request.ip });
      const receipt = await createVotingReceipt(tx as unknown as PrismaClient, { ballotId: ballot.id, meetingId, agendaItemId, voterId: current.userId });
      return { ballot, receipt };
    }, { isolationLevel: 'Serializable' });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return reply.code(409).send({ error: 'ONE_MEMBER_ONE_VOTE' });
    throw error;
  }
});

app.get('/api/assistant/status', async () => { const providers = assistantProviderStatus(); return { enabled: providers.enabled, providers, privacyMode: 'best-effort-pii-filter', fallback: 'automatic' }; });
app.post('/api/assistant/chat', async (request, reply) => {
  const input = body<{ provider?: 'auto' | 'yandex' | 'deepseek' | 'mistral' | 'groq' | 'alice' | 'gigachat' | 'ollama'; message?: string; history?: Array<{role:'user'|'assistant';content:string}> }>(request);
  try { return await answerAssistant(input); }
  catch (error) {
    const code = error instanceof Error ? error.message : 'ASSISTANT_ERROR';
    const status = code === 'ASSISTANT_PERSONAL_DATA_BLOCKED' ? 422 : code.includes('NOT_CONFIGURED') ? 503 : code === 'ASSISTANT_RATE_LIMITED' ? 429 : 400;
    return reply.code(status).send({ error: code });
  }
});

app.setErrorHandler((error, request, reply) => {
  const message = error instanceof Error ? error.message : 'INTERNAL_ERROR';
  if (message.startsWith('FORBIDDEN:')) {
    const suffix = message.slice('FORBIDDEN:'.length).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase();
    return reply.code(403).send({ error: 'FORBIDDEN_' + (suffix || 'ACTION') });
  }
  if (message.includes('FORBIDDEN')) return reply.code(403).send({ error: 'FORBIDDEN_ACTION' });
  if (message === 'UNAUTHENTICATED') return reply.code(401).send({ error: message });
  if (message.includes('NOT_FOUND')) return reply.code(404).send({ error: message });
  if (message.includes('IDEMPOTENCY_KEY_CONFLICT') || message.includes('CHARGE_ALREADY_PAID') || message.includes('NOT_AWAITING') || message === 'PRIVATE_CHAT_MESSAGE_DELETED') return reply.code(409).send({ error: message });
  if (message.endsWith('_NOT_CONFIGURED') || message.startsWith('BANK_DETAILS_NOT_CONFIGURED')) return reply.code(503).send({ error: message });
  if (message.includes('REQUIRED') || message.startsWith('INVALID_') || message.includes('_INVALID') || message.endsWith('_LIMIT') || message.endsWith('_EXPIRED') || message === 'MEETING_LIVEKIT_ROOM_NOT_CONFIGURED' || error instanceof RangeError) return reply.code(400).send({ error: message });
  request.log.error({ err: error }, 'API request failed');
  return reply.code(500).send({ error: 'INTERNAL_ERROR' });
});

app.addHook('onClose', async () => { await realtimeGateway.closeAll(); await prisma.$disconnect(); });
const port = Number(process.env.PORT ?? process.env.API_PORT ?? 4000);
const host = process.env.HOST ?? process.env.API_HOST ?? '0.0.0.0';
if (process.env.API_DISABLE_LISTEN !== 'true') {
  try {
    const realtimeReady = await realtimeGateway.waitUntilConnected(30_000);
    if (!realtimeReady) app.log.warn('PostgreSQL realtime LISTEN/NOTIFY is not connected yet; API will start and the listener will keep retrying');
    await app.listen({ port, host });
  }
  catch (error) { app.log.error(error); await realtimeGateway.closeAll(); await prisma.$disconnect(); process.exitCode = 1; }
}
