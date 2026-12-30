/**
 * Единый адаптер данных СПК.
 * static: JSON из public/data + локальный overlay (IndexedDB, localStorage fallback).
 * api: REST /api с HttpOnly JWT-cookie (credentials: include).
 */
import { createCrossTabChange, isCrossTabChange, publishCrossTabChange, CROSS_TAB_CHANGE_KEY } from '../utils/crossTabSync';
import { OFFLINE_DB_NAME, OFFLINE_DB_VERSION, OVERLAY_STORE, upgradeOfflineDatabase, clearReadCacheForUser, getReadCacheRecord, isReadCacheFresh, putReadCacheRecord, type ReadCacheResult } from './offlineStorage';
import { createLiveSyncHub } from '../utils/liveSync';
import { createRealtimePushClient } from '../utils/realtimePush';

export type DataMode = 'static' | 'api';
type JsonRecord = Record<string, unknown>;
export type BudgetPeriodId = '2025-2026' | '2026-2027';
export const FORUM_CATEGORIES = ['Общие вопросы СПК','Объявления и решения правления','Документы и собрания','Взносы, сметы и платежи','Дороги, сети и инфраструктура','Электроснабжение и счётчики','Вода, отходы и экология','Земля, границы и кадастр','Безопасность и охрана','Благоустройство и общие работы','Садоводство: посадки и уход','Почва, удобрения и компост','Болезни растений и вредители','Урожай, хранение и переработка','Теплицы, полив и инструменты','Соседская помощь и обмен','Предложения и инициативы'] as const;
export type ForumCategory = typeof FORUM_CATEGORIES[number];
export type LocalForumReply = { id: string; topicId: string; body: string; createdAt: string };
export type LocalForumState = { categories: Record<string, ForumCategory>; replies: LocalForumReply[]; helpful: Record<string, boolean> };
export const ATTACHMENT_MIME_BY_EXTENSION: Record<string,string> = {
 pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 odt:'application/vnd.oasis.opendocument.text',rtf:'application/rtf',txt:'text/plain',md:'text/markdown',
 xls:'application/vnd.ms-excel',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 ods:'application/vnd.oasis.opendocument.spreadsheet',csv:'text/csv',tsv:'text/tab-separated-values',json:'application/json',
 jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',heic:'image/heic',heif:'image/heif',
 gif:'image/gif',bmp:'image/bmp',tif:'image/tiff',tiff:'image/tiff'
};
export type AttachmentMetadata = { id:string; fileName:string; mimeType:string; sizeBytes:number; sha256:string; createdAt:string; category?:string };
export type AppealRecipient = 'CHAIRMAN'|'BOARD';
export type AppealStatus = 'OPEN'|'IN_PROGRESS'|'ANSWERED'|'CLOSED';
export type AppealEntry = {id:string;authorId:string;body:string;createdAt:string};
export type AppealRecord = {id:string;subject:string;recipient:AppealRecipient;status:AppealStatus;entries:AppealEntry[];createdAt:string};
export type MeetingRecord = {id:string;title:string;startsAt:string;endsAt:string;form:'IN_PERSON'|'HYBRID'|'ABSENTEE';eligibleVoters:number;agendaItems:Array<{id:string;orderNo:number;question:string;counts:{FOR:number;AGAINST:number;ABSTAIN:number};total:number;hasVoted:boolean;quorumReached:boolean}>};
export type CalendarEventRecord = {id:string;title:string;kind:string;startsAt:string;endsAt:string;description:string|null};
export type DocumentRecord = {id:string;title:string;category:string;workflowStatus:string;documentYear:number|null;plotNumber:string|null;ownerUserId:string|null;deletedAt:string|null;versions:Array<{id:string;versionNo?:number;fileName:string|null;mimeType:string|null;sizeBytes:number|null;sha256:string|null;createdAt:string}>};
export type PrivateChatContact = { id:string; fullName:string };
export type PrivateChatMember = { id:string; fullName:string; role:string };
export type PrivateChatConversation = { id:string; title:string|null; displayTitle:string; currentUserId:string; myRole:string; isGroup:boolean; updatedAt:string; members:PrivateChatMember[]; lastMessage:{id:string;body:string;createdAt:string;senderId:string;senderName:string}|null; unreadCount:number };
export type PrivateChatMessage = { id:string; body:string; createdAt:string; editedAt:string|null; deleted:boolean; editable:boolean; mine:boolean; sender:{id:string;fullName:string}; replyTo:{id:string;body:string;senderName:string}|null; attachments:Array<{id:string;fileName:string;mimeType:string;sizeBytes:number;sha256:string;createdAt:string}>; reactions:Record<string,{count:number;mine:boolean}>; readByCount:number; recipientCount:number };
export type GuestChatMessage = {id:string;body:string;createdAt:string};
export type ChannelChatMessage = {id:string;body:string;createdAt:string;mine:boolean;author:{id:string;fullName:string};replyToId?:string|null};
export type ForumTopicRecord = {id:string;body:string;category:ForumCategory;createdAt:string;canEdit:boolean;pinned:boolean;lastActivityAt:string;author:{displayName:string;role:string};repliesCount:number;replies:Array<{id:string;topicId:string;body:string;createdAt:string;author:{displayName:string;role:string}}>;likesCount:number;likedByMe:boolean};
export type CallAccess = {serverUrl:string;token:string;roomName:string;kind:'CHAT'|'MEETING'|'PUBLIC';host:boolean};

function bytesToBase64(bytes:Uint8Array):string { let binary=''; for(let i=0;i<bytes.length;i+=0x8000) binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000)); return btoa(binary); }
function base64ToBlob(value:string,mimeType:string):Blob { const binary=atob(value);const bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);return new Blob([bytes],{type:mimeType}); }

export type AccessPoint = { id: string; name: string; detail: string; lat?: number | null; lon?: number | null; xPercent?: number | null; yPercent?: number | null; approximate?: boolean; coordinateNote?: string };
export function isValidAccessPointCoordinates(lat: unknown, lon: unknown): lat is number { return typeof lat === 'number' && Number.isFinite(lat) && lat >= -90 && lat <= 90 && typeof lon === 'number' && Number.isFinite(lon) && lon >= -180 && lon <= 180; }
export type BudgetLine = { id: string; label: string; planRub: number | null; spentRub: number | null; note?: string };
export type BudgetPeriod = { periodId: BudgetPeriodId; label: string; ownerPlots: number; months: number; lines: BudgetLine[]; yearTotalRub: number; periodTotalRub: number; monthTotalRub: number; perPlotYearRub: number; perPlotPeriodRub: number; published?: boolean };
export const BUDGET_PERIODS: Record<BudgetPeriodId, Omit<BudgetPeriod, 'lines' | 'yearTotalRub' | 'periodTotalRub' | 'monthTotalRub' | 'perPlotYearRub' | 'perPlotPeriodRub'>> = {
  '2025-2026': { periodId: '2025-2026', label: '2025–2026 гг.', ownerPlots: 267, months: 12 },
  '2026-2027': { periodId: '2026-2027', label: '2026–2027 гг.', ownerPlots: 267, months: 17 },
};
export function calculateBudgetPeriod(periodId: BudgetPeriodId, lines: BudgetLine[], annualFallbackRub = 0, periodFallbackRub = 0, ownerPlots = BUDGET_PERIODS[periodId].ownerPlots, published?: boolean): BudgetPeriod {
  const meta = BUDGET_PERIODS[periodId];
  const lineTotal = lines.reduce((sum, line) => sum + (Number.isFinite(line.planRub) ? Number(line.planRub) : 0), 0);
  const periodTotalRub = lines.length ? lineTotal : periodFallbackRub || annualFallbackRub * meta.months / 12;
  const yearTotalRub = meta.months === 17 ? (lines.length ? lineTotal * 12 / 17 : annualFallbackRub || periodTotalRub * 12 / 17) : (lines.length ? lineTotal : annualFallbackRub || periodTotalRub);
  const monthTotalRub = meta.months === 17 ? periodTotalRub / 17 : yearTotalRub / 12;
  return { ...meta, ownerPlots, lines, yearTotalRub, periodTotalRub, monthTotalRub, perPlotYearRub: yearTotalRub / ownerPlots, perPlotPeriodRub: periodTotalRub / ownerPlots, published: published ?? lines.some(line => typeof line.planRub === 'number' && Number.isFinite(line.planRub)) };
}
export type CaptchaProvider = 'hmac'|'smartcaptcha'|'turnstile';
export type CaptchaChallenge = { provider:CaptchaProvider; question?:string; token?:string; expiresAt?:string; localAnswer?:string; siteKey?:string };
export type RegistrationInput = { fullName?:string; plotNumber:string; membershipStatus?:'MEMBER'|'NON_MEMBER'; plotRelation?:'OWNER'|'TENANT'|'FAMILY_MEMBER'|'GARDENER'; phone:string; email:string; password:string; requestedRole?:'GARDENER_MEMBER'|'USER_NON_MEMBER'; consentAccepted:boolean; captcha?:{token?:string;answer?:string;response?:string} };
export type RegistrationResult = { requestId:string; approvalStatus:string; delivery:{email:string;phone:string} };
export type AdminRoleCode = 'ADMIN'|'CHAIRMAN'|'BOARD'|'ACCOUNTANT'|'AUDITOR'|'GARDENER_MEMBER'|'USER_NON_MEMBER';
export type AdminUser = {id:string;phone:string;fullName:string;activeRole:AdminRoleCode;roles:AdminRoleCode[];createdAt:string};
export type AdminUserInput = {phone:string;fullName:string;password?:string;activeRole:AdminRoleCode;roles:AdminRoleCode[]};
export type RegistrationAdminItem = { id:string; fullName?:string|null; plotNumber:string; membershipStatus?:string; plotRelation?:string; requestedRole:string; emailVerifiedAt:string|null; phoneVerifiedAt:string|null; esiaVerifiedAt:string|null; approvalStatus:string; createdAt:string; phone?:string; email?:string; localOnly?:boolean; deliveryStatus?:'local_demo'; phoneCode?:string; emailCode?:string };
type RuntimeConfig = { dataSource?: DataMode; apiUrl?: string; captchaProvider?:CaptchaProvider; captchaSiteKey?:string; esiaOptional?:boolean };
declare global { interface Window { __SPK_RUNTIME_CONFIG__?: RuntimeConfig } }
let MODE: DataMode = (typeof window !== 'undefined' ? window.__SPK_RUNTIME_CONFIG__?.dataSource : undefined) ?? (import.meta.env.VITE_DATA_SOURCE === 'api' ? 'api' : import.meta.env.VITE_DATA_SOURCE === 'static' ? 'static' : import.meta.env.VITE_USE_API !== 'false' ? 'api' : 'static');
const STORE = OVERLAY_STORE;
const LS_PREFIX = 'spk-data-overlay:';
let API_ROOT = ((typeof window !== 'undefined' ? window.__SPK_RUNTIME_CONFIG__?.apiUrl : undefined) ?? import.meta.env.VITE_API_URL ?? '/api').replace(/\/$/, '');
function validApiRoot(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false;
  const candidate = value.trim();
  if (candidate.startsWith('/') && !candidate.startsWith('//')) return true;
  try { const url = new URL(candidate); return url.protocol === 'https:' && !url.username && !url.password; } catch { return false; }
}
export function getRuntimeConfig(): Readonly<RuntimeConfig> { return typeof window === 'undefined' ? {} : (window.__SPK_RUNTIME_CONFIG__ ?? {}); }
export function isEsiaOptional(): boolean { return getRuntimeConfig().esiaOptional !== false; }
export async function initializeRuntimeConfig(): Promise<void> {
  if (typeof window === 'undefined') return;
  let config: RuntimeConfig = window.__SPK_RUNTIME_CONFIG__ ?? {};
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5_000);
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}runtime-config.json`, { cache: 'no-store', credentials: 'omit', signal: controller.signal });
    if (response.ok) config = { ...config, ...await response.json() as RuntimeConfig };
  } catch { /* Optional runtime config: bounded wait, build-time defaults remain usable. */ }
  finally { window.clearTimeout(timeout); }
  if (config.dataSource === 'api' || config.dataSource === 'static') MODE = config.dataSource;
  if (validApiRoot(config.apiUrl)) API_ROOT = config.apiUrl.replace(/\/$/, '');
  window.__SPK_RUNTIME_CONFIG__ = config;
}
const STATIC_FILES: Record<string, string> = {
  landing: 'landing.json', infrastructure: 'infrastructure.json',
  meetings: 'meetings.json',
  accessPoints: 'access-points.json', messengers: 'messengers.json',
  weatherFallback: 'weather-fallback.json',
};
let dbPromise: Promise<IDBDatabase | null> | undefined;
let activeCacheUserId: string | null = null;
const PUBLIC_READ_CACHE_ALLOWLIST = new Set(['public/landing']);
const READ_CACHE_SCHEMA_VERSION = 1;
async function switchCacheUser(userId: string): Promise<void> {
  if (!userId.trim()) return;
  if (activeCacheUserId && activeCacheUserId !== userId) {
    const db = await openDb();
    if (db) await clearReadCacheForUser(db, activeCacheUserId);
  }
  activeCacheUserId = userId;
}
const liveSync = createLiveSyncHub({
  isActive: () => typeof document === 'undefined' || document.visibilityState === 'visible',
});
let dataChannel: BroadcastChannel | null = null;
let realtimePushStop: (() => void) | null = null;
function ensureRealtimePush() {
  if (realtimePushStop || MODE !== 'api' || typeof window === 'undefined') return;
  realtimePushStop = createRealtimePushClient({
    endpoint: () => `${API_ROOT}/realtime`,
    onEvent: event => {
      if (event.collection === '*') liveSync.notifyAll();
      else liveSync.notify(event.collection);
    },
    onConnectionChange: connected => liveSync.setPushConnected(connected),
  });
}
function stopRealtimePush() {
  realtimePushStop?.();
  realtimePushStop = null;
}
function notifyDataChanged(collection: string) {
  liveSync.notify(collection);
  const payload = createCrossTabChange(collection);
  try { publishCrossTabChange(payload, dataChannel, typeof localStorage === 'undefined' ? null : localStorage); } catch { /* storage can be disabled */ }
}
function ensureDataChannel() {
  if (typeof BroadcastChannel === 'undefined' || dataChannel) return;
  try {
    dataChannel = new BroadcastChannel('spk-data-adapter');
    dataChannel.onmessage = event => {
      if (event.data && typeof event.data === 'object' && 'collection' in event.data && typeof event.data.collection === 'string') {
        const collection = event.data.collection;
        if (isCrossTabChange(event.data, collection)) liveSync.notify(collection);
      }
    };
  } catch { dataChannel = null; }
}


function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!dbPromise) dbPromise = new Promise(resolve => {
    const request = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    request.onupgradeneeded = event => { upgradeOfflineDatabase(request.result, event.oldVersion); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
  return dbPromise;
}
function readLs<T>(key: string): T | undefined {
  try { const raw = localStorage.getItem(LS_PREFIX + key); return raw === null ? undefined : JSON.parse(raw) as T; } catch { return undefined; }
}
function writeLs(key: string, value: unknown): boolean {
  try { localStorage.setItem(LS_PREFIX + key, JSON.stringify(value)); return true; } catch { return false; }
}
async function readOverlay<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  if (db) {
    const value = await new Promise<T | undefined>(resolve => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      request.onsuccess = () => resolve(request.result as T | undefined);
      request.onerror = () => resolve(undefined);
    });
    if (value !== undefined) return value;
  }
  return readLs<T>(key);
}
async function writeOverlay(key: string, value: unknown): Promise<void> {
  const localStored = writeLs(key, value);
  const db = await openDb();
  if (!db) { if (!localStored) { const error = new Error('BROWSER_STORAGE_QUOTA_EXCEEDED'); error.name = 'QuotaExceededError'; throw error; } return; }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => {
      if (localStored) resolve();
      else reject(tx.error ?? Object.assign(new Error('BROWSER_STORAGE_QUOTA_EXCEEDED'), { name: 'QuotaExceededError' }));
    };
  });
}
async function deleteOverlay(key:string):Promise<void>{
  try{localStorage.removeItem(LS_PREFIX+key);}catch{/* ignore */}
  const db=await openDb();
  if(db)await new Promise<void>(resolve=>{const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).delete(key);tx.oncomplete=tx.onerror=tx.onabort=()=>resolve();});
}
async function deleteOverlays(): Promise<void> {
  try { for (let i=localStorage.length-1;i>=0;i--) { const key=localStorage.key(i); if (key?.startsWith(LS_PREFIX)) localStorage.removeItem(key); } } catch { /* ignore */ }
  const db = await openDb();
  if (db) await new Promise<void>(resolve => { const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).clear();tx.oncomplete=tx.onerror=tx.onabort=()=>resolve(); });
}
async function fetchBase<T>(collection: string): Promise<T> {
  const file = STATIC_FILES[collection];
  if (!file) return [] as T;
  const response = await fetch(`${import.meta.env.BASE_URL}data/${file}`);
  if (!response.ok) throw new Error(`STATIC_DATA_UNAVAILABLE:${file}`);
  return response.json() as Promise<T>;
}
const IDEMPOTENT_POST_PATHS = [
  /^role-appointments\/mine$/,
  /^admin\/role-appointments$/,
  /^admin\/role-appointments\/[^/]+\/(?:approve|reject|revoke)$/,
  /^admin\/registration-requests\/[^/]+\/(?:approve|reject)$/,
  /^privacy\/staff-acknowledgements$/,
  /^privacy\/own-data-consent$/,
  /^privacy\/own-data-consent\/withdraw$/,
  /^documents\/upload$/,
  /^privacy\/consents$/,
  /^privacy\/consents\/[^/]+\/withdraw$/,
  /^admin\/privacy\/consents\/purposes$/,
  /^admin\/privacy\/consents\/purposes\/[^/]+\/activate$/,
] as const;
const pendingIdempotencyKeys = new Map<string, string>();
function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

export class DataAdapter {
  get mode(): DataMode { return MODE; }
  get isStatic() { return this.mode === 'static'; }
  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const relative = path.startsWith('/api/') ? path.slice(5) : path.replace(/^\//, '');
    const apiOnlyPath = relative.startsWith('auth/') || relative.startsWith('public/landing') || relative.startsWith('public/guest-chat/messages') || relative.startsWith('weather') || relative.startsWith('appeals') || relative.startsWith('chat/') || relative.startsWith('forum/topics') || relative === 'calls/access' || relative === 'meetings' || relative.startsWith('calendar/events') || relative.startsWith('documents') || relative.startsWith('admin/landing/') || relative === 'portal/gate-cameras' || /^meetings\/[^/]+\/agenda\/[^/]+\/ballots(?:\?|$)/.test(relative);
    if (this.isStatic && !apiOnlyPath) throw new Error('API_OPERATION_UNAVAILABLE_IN_STATIC_MODE');
    const headers = new Headers(init.headers);
    const method = (init.method ?? 'GET').toUpperCase();
    const pathname = relative.split('?')[0] ?? '';
    let idempotencyFingerprint = '';
    if (method === 'POST' && IDEMPOTENT_POST_PATHS.some(pattern => pattern.test(pathname))) {
      idempotencyFingerprint = method + ':' + pathname + ':' + (typeof init.body === 'string' ? init.body : '');
      if (!headers.has('Idempotency-Key')) {
        const key = pendingIdempotencyKeys.get(idempotencyFingerprint) ?? createIdempotencyKey();
        pendingIdempotencyKeys.set(idempotencyFingerprint, key);
        headers.set('Idempotency-Key', key);
      }
    }
    if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type','application/json');
    let response: Response;
    try { response = await fetch(`${API_ROOT}/${relative}`, { ...init, headers, credentials: 'include' }); }
    catch { throw new Error('NETWORK_UNAVAILABLE'); }
    if (!response.ok) {
      const payload = await response.json().catch(() => null) as { error?: string; message?: string } | null;
      if (response.status === 401) {
        if (relative === 'auth/login' || relative === 'auth/mfa/verify') throw new Error(payload?.error ?? payload?.message ?? 'INVALID_CREDENTIALS');
        stopRealtimePush();
        if (payload?.error === 'UNAUTHENTICATED') throw new Error('UNAUTHENTICATED');
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('spk:session-expired'));
        throw new Error('SESSION_EXPIRED');
      }
      if (response.status === 403) throw new Error('ACCESS_DENIED');
      throw new Error(payload?.message ?? payload?.error ?? `HTTP_${response.status}`);
    }
    if (response.status === 204) {
      if (idempotencyFingerprint) pendingIdempotencyKeys.delete(idempotencyFingerprint);
      if (relative === 'auth/logout') stopRealtimePush();
      return undefined as T;
    }
    const payload = await response.json() as T;
    if ((relative === 'auth/login' || relative === 'auth/me') && payload && typeof payload === 'object' && 'userId' in payload && typeof (payload as {userId?:unknown}).userId === 'string') await switchCacheUser((payload as {userId:string}).userId);
    if (idempotencyFingerprint) pendingIdempotencyKeys.delete(idempotencyFingerprint);
    if (relative === 'auth/login' || relative === 'auth/mfa/verify' || relative === 'auth/me') ensureRealtimePush();
    if (relative === 'auth/logout') stopRealtimePush();
    return payload;
  }
  async loadCaptcha(): Promise<CaptchaChallenge> {
    const response=await this.request<CaptchaChallenge & {captchaProvider?:CaptchaProvider}>('auth/captcha');
    return {...response,provider:response.captchaProvider??response.provider??'hmac',siteKey:response.siteKey};
  }
  async submitRegistration(input:RegistrationInput):Promise<RegistrationResult>{ return this.request<RegistrationResult>('auth/register',{method:'POST',body:JSON.stringify(input)}); }
  async getMe():Promise<{userId:string;assignedRoles:string[];activeRole:string;permissions:string[]}>{ return this.request('auth/me'); }
  async setActiveRole(activeRole:string):Promise<void>{ await this.request('auth/active-role',{method:'POST',body:JSON.stringify({activeRole})}); }
  async listMyAppeals():Promise<AppealRecord[]>{ return this.request('appeals/mine'); }
  async listAppealsInbox():Promise<AppealRecord[]>{ return this.request('appeals/inbox'); }
  async createAppeal(input:{recipient:AppealRecipient;subject:string;body:string;consentAccepted:true}):Promise<Pick<AppealRecord,'id'|'subject'|'recipient'|'status'|'entries'>>{ const result=await this.request<Pick<AppealRecord,'id'|'subject'|'recipient'|'status'|'entries'>>('appeals',{method:'POST',body:JSON.stringify(input)});notifyDataChanged('appeals');return result; }
  async replyToAppeal(ticketId:string,body:string):Promise<{id:string;status:AppealStatus;entries:AppealEntry[]}>{ const result=await this.request<{id:string;status:AppealStatus;entries:AppealEntry[]}>(`appeals/${encodeURIComponent(ticketId)}/replies`,{method:'POST',body:JSON.stringify({body})});notifyDataChanged('appeals');return result; }
  async setAppealStatus(ticketId:string,status:AppealStatus):Promise<{id:string;status:AppealStatus}>{ const result=await this.request<{id:string;status:AppealStatus}>(`appeals/${encodeURIComponent(ticketId)}/status`,{method:'PATCH',body:JSON.stringify({status})});notifyDataChanged('appeals');return result; }
  async listMeetings():Promise<MeetingRecord[]>{ return this.request('meetings'); }
  async castMeetingBallot(meetingId:string,agendaItemId:string,choice:'FOR'|'AGAINST'|'ABSTAIN'):Promise<{ballot:{id:string;choice:string};receipt:unknown}>{const result=await this.request<{ballot:{id:string;choice:string};receipt:unknown}>(`meetings/${encodeURIComponent(meetingId)}/agenda/${encodeURIComponent(agendaItemId)}/ballots`,{method:'POST',body:JSON.stringify({choice})});notifyDataChanged('meetings');return result;}
  async createMeeting(input:{title:string;form:'IN_PERSON'|'HYBRID'|'ABSENTEE';startsAt:string;endsAt:string;agendaQuestions:string[]}):Promise<{id:string;title:string;startsAt:string;endsAt:string;form:'IN_PERSON'|'HYBRID'|'ABSENTEE';agendaItems:Array<{id:string;orderNo:number;question:string}>}>{ const result=await this.request<{id:string;title:string;startsAt:string;endsAt:string;form:'IN_PERSON'|'HYBRID'|'ABSENTEE';agendaItems:Array<{id:string;orderNo:number;question:string}>}>('meetings',{method:'POST',body:JSON.stringify(input)});notifyDataChanged('meetings');return result; }
  async listCalendarEvents(range?:{from?:string;to?:string}):Promise<CalendarEventRecord[]>{ const query=new URLSearchParams();if(range?.from)query.set('from',range.from);if(range?.to)query.set('to',range.to);const suffix=query.toString();return this.request(`calendar/events${suffix?'?'+suffix:''}`); }
  async createCalendarEvent(input:{title:string;kind:string;startsAt:string;endsAt:string;description?:string|null}):Promise<CalendarEventRecord>{ const result=await this.request<CalendarEventRecord>('calendar/events',{method:'POST',body:JSON.stringify(input)});notifyDataChanged('calendar-events');return result; }
  async login<T = {userId:string;assignedRoles:string[];activeRole:string}|{mfaRequired:true;challengeToken:string;expiresInSeconds:number}>(login:string,password:string,captcha?:{token?:string;answer?:string;response?:string}):Promise<T>{ return this.request<T>('auth/login',{method:'POST',body:JSON.stringify({login,password,captcha})}); }
  async logout():Promise<void>{ await this.request('auth/logout',{method:'POST',body:'{}'}); const userId = activeCacheUserId; activeCacheUserId = null; if (userId) { const db = await openDb(); if (db) await clearReadCacheForUser(db, userId); } }
  async verifyRegistrationContact(requestId:string,channel:'phone'|'email',code:string):Promise<{verified:boolean;channel:string}>{ return this.request('auth/verify-contact',{method:'POST',body:JSON.stringify({requestId,channel,code})}); }
  async getEsiaStatus():Promise<{status:'configured'|'not_configured';esiaEnabled:boolean}>{ return this.request('auth/esia/status'); }
  async listRegistrationRequests():Promise<RegistrationAdminItem[]>{ return this.request('admin/registration-requests'); }
  async decideRegistration(requestId:string,decision:'approve'|'reject'):Promise<{approvalStatus:string}>{
    const result=await this.request<{approvalStatus:string}>('admin/registration-requests/'+encodeURIComponent(requestId)+'/'+decision,{method:'POST',body:'{}'});notifyDataChanged('registration-requests');return result;
  }
  async listAdminUsers():Promise<AdminUser[]> {
    if (this.isStatic) throw new Error('ADMIN_USER_MANAGEMENT_REQUIRES_API_MODE');
    return this.request<AdminUser[]>('admin/users');
  }
  async createAdminUser(input:AdminUserInput):Promise<AdminUser> {
    if (this.isStatic) throw new Error('ADMIN_USER_MANAGEMENT_REQUIRES_API_MODE');
    const user=await this.request<AdminUser>('admin/users',{method:'POST',body:JSON.stringify(input)}); notifyDataChanged('admin-users'); return user;
  }
  async updateAdminUser(userId:string,input:AdminUserInput):Promise<AdminUser> {
    if (this.isStatic) throw new Error('ADMIN_USER_MANAGEMENT_REQUIRES_API_MODE');
    const user=await this.request<AdminUser>('admin/users/'+encodeURIComponent(userId),{method:'PATCH',body:JSON.stringify(input)}); notifyDataChanged('admin-users'); return user;
  }
  async loadFile<T>(fileName: string): Promise<T> {
    const collection = Object.keys(STATIC_FILES).find(key => STATIC_FILES[key] === fileName);
    if (!collection) throw new Error('UNKNOWN_STATIC_DATA_FILE:' + fileName);
    const [base, overlay] = await Promise.all([fetchBase<T>(collection), readOverlay<T>(collection)]);
    return overlay ?? base;
  }
  async list<T = JsonRecord>(collection: string): Promise<T[]> {
    if (['membershipBudget','targetBudget','announcements','contacts'].includes(collection)) {
      const landing = await this.getPublicLanding();
      const section = landing.content?.[collection] ?? {};
      if (collection === 'announcements' || collection === 'contacts') return (Array.isArray(section.items) ? section.items : []) as T[];
      return Object.values(section.periods ?? {}).flatMap((period: any) => Array.isArray(period?.lines) ? period.lines : []) as T[];
    }
    if (!this.isStatic || collection === 'meetings') return this.request<T[]>(collection);
    const [base, overlay] = await Promise.all([fetchBase<T[]>(collection), readOverlay<T[]>(collection)]);
    return overlay ?? base;
  }
  async get<T = JsonRecord>(collection: string, id: string): Promise<T | undefined> {
    const rows = await this.list<T & {id?: string}>(collection);
    return rows.find(row => row.id === id);
  }
  async save<T extends {id: string}>(collection: string, value: T): Promise<T> {
    if (collection === 'membershipBudget' || collection === 'targetBudget') throw new Error('BUDGET_WRITES_REQUIRE_SAVE_BUDGET_PERIOD');
    if (collection === 'announcements' || collection === 'contacts') {
      const landing = await this.getPublicLanding();
      const previous = landing.content?.[collection] ?? {};
      const rows = Array.isArray(previous.items) ? previous.items as T[] : [];
      const next = [...rows.filter(row => row.id !== value.id), value];
      await this.saveLandingSection(collection,{...previous,items:next});
      return value;
    }
    if (!this.isStatic) { const saved = await this.request<T>(collection, { method: 'POST', body: JSON.stringify(value) }); notifyDataChanged(collection); return saved; }
    const rows = await this.list<T>(collection);
    const next = [...rows.filter(row => row.id !== value.id), value];
    await writeOverlay(collection, next);
    notifyDataChanged(collection);
    return value;
  }
  async remove(collection: string, id: string): Promise<void> {
    if (collection === 'membershipBudget' || collection === 'targetBudget') throw new Error('BUDGET_WRITES_REQUIRE_SAVE_BUDGET_PERIOD');
    if (collection === 'announcements' || collection === 'contacts') {
      const landing = await this.getPublicLanding();
      const previous = landing.content?.[collection] ?? {};
      const rows = Array.isArray(previous.items) ? previous.items as Array<{id?:string}> : [];
      await this.saveLandingSection(collection,{...previous,items:rows.filter(row => row.id !== id)});
      return;
    }
    if (!this.isStatic) { await this.request(`${collection}/${encodeURIComponent(id)}`, { method: 'DELETE' }); notifyDataChanged(collection); return; }
    const rows = await this.list<{id:string}>(collection);
    await writeOverlay(collection, rows.filter(row => row.id !== id));
    notifyDataChanged(collection);
  }
  async saveSnapshot(key: string, value: unknown): Promise<void> { if (['membershipBudget','targetBudget','announcements','contacts'].includes(key)) throw new Error('LANDING_DATA_REQUIRES_SERVER_API'); await writeOverlay(key, value); notifyDataChanged(key); }
  async clearLocalOverlay(key:string):Promise<void>{await deleteOverlay(key);notifyDataChanged(key);}
  async getMusicPlaylist(): Promise<string> {
    if (this.isStatic) return (await readOverlay<string>('musicPlaylistLink')) ?? '';
    const response = await this.request<{content?:{radioSettings?:{playlistUrl?:string}}}>('public/landing');
    return response.content?.radioSettings?.playlistUrl ?? '';
  }
  async saveMusicPlaylist(playlistUrl: string): Promise<void> {
    if (this.isStatic) { await writeOverlay('musicPlaylistLink', playlistUrl); notifyDataChanged('musicPlaylistLink'); return; }
    await this.request('admin/landing/radioSettings', { method:'PATCH', body:JSON.stringify({content:{playlistUrl}}) });
  }
  /**
   * Public GET cache with explicit freshness state. Only the exact public landing
   * endpoint is eligible; authenticated/private resources are never persisted.
   * HTTP/auth failures propagate. Only transport loss may return a stale snapshot.
   */
  async requestCached<T>(path: string, ttlMs = 5 * 60_000): Promise<ReadCacheResult<T>> {
    const relative = path.replace(/^\\/api\\//, '').replace(/^\\//, '');
    const methodPath = relative.split('?')[0] ?? '';
    if (this.isStatic || !PUBLIC_READ_CACHE_ALLOWLIST.has(methodPath) || relative !== methodPath) throw new Error('OFFLINE_READ_CACHE_ENDPOINT_NOT_ALLOWED');
    if (!activeCacheUserId) {
      const data = await this.request<T>(relative);
      return { data, stale: false, offline: false, fetchedAt: Date.now(), expiresAt: null, serverVersion: null };
    }
    const userId = activeCacheUserId;
    const db = await openDb();
    const cached = db ? await getReadCacheRecord(db, userId, 'api', methodPath, methodPath) : undefined;
    try {
      const response = await fetch(`${API_ROOT}/${relative}`, { method: 'GET', credentials: 'include', headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`HTTP_${response.status}`);
      const data = await response.json() as T;
      const fetchedAt = Date.now(), expiresAt = fetchedAt + Math.max(0, ttlMs);
      const serverVersion = response.headers.get('ETag');
      if (db) await putReadCacheRecord(db, { userId, mode: 'api', collection: methodPath, cacheKey: methodPath, payload: data, serverVersion, fetchedAt, expiresAt, visibility: 'public', schemaVersion: READ_CACHE_SCHEMA_VERSION });
      return { data, stale: false, offline: false, fetchedAt, expiresAt, serverVersion };
    } catch (error) {
      const networkUnavailable = error instanceof TypeError || (error instanceof Error && error.message === 'NETWORK_UNAVAILABLE');
      if (!networkUnavailable) throw error;
      if (!cached) throw new Error('NETWORK_UNAVAILABLE');
      return { data: cached.payload as T, stale: !isReadCacheFresh(cached), offline: true, fetchedAt: cached.fetchedAt, expiresAt: cached.expiresAt, serverVersion: cached.serverVersion };
    }
  }
  async getPublicLandingCached(ttlMs = 5 * 60_000): Promise<ReadCacheResult<{content:Record<string,any>;[key:string]:any}>> {
    return this.requestCached('public/landing', ttlMs);
  }
  async getPublicLanding():Promise<{content:Record<string,any>;[key:string]:any}>{return this.request('public/landing');}
  async saveLandingSection(section:string,content:Record<string,unknown>):Promise<{section:string;content:Record<string,unknown>;updatedAt:string}>{const result=await this.request<{section:string;content:Record<string,unknown>;updatedAt:string}>('admin/landing/'+encodeURIComponent(section),{method:'PATCH',body:JSON.stringify({content})});notifyDataChanged(section);notifyDataChanged('public-landing');return result;}
  async getGateCameras():Promise<{items:Array<{id:'central'|'fire';label:string;mode:'hls'|'webrtc'|'snapshot';url:string}>}>{return this.request('portal/gate-cameras');}
  async getBudgetPeriod(section: 'membershipBudget' | 'targetBudget', periodId: BudgetPeriodId): Promise<BudgetPeriod> {
    const response = await this.getPublicLanding();
    const stored = response.content?.[section] as Record<string, any> | undefined;
    const saved = (stored?.periods ?? {})[periodId] as Partial<BudgetPeriod> | undefined;
    const lines = Array.isArray(saved?.lines) ? saved.lines : [];
    return calculateBudgetPeriod(periodId, lines, Number(saved?.yearTotalRub ?? 0), Number(saved?.periodTotalRub ?? 0), Number(saved?.ownerPlots ?? BUDGET_PERIODS[periodId].ownerPlots), saved?.published);
  }
  async saveBudgetPeriod(section: 'membershipBudget' | 'targetBudget', period: BudgetPeriod): Promise<BudgetPeriod> {
    const normalized = calculateBudgetPeriod(period.periodId, period.lines, period.yearTotalRub, period.periodTotalRub, period.ownerPlots, period.published);
    const response = await this.getPublicLanding();
    const previous = (response.content?.[section] ?? {}) as Record<string, any>;
    const periods = { ...(previous.periods ?? {}), [period.periodId]: normalized };
    await this.saveLandingSection(section,{...previous,periods});
    return normalized;
  }

  subscribe(collection: string, listener: () => void, pollMs = 60_000): () => void {
    ensureDataChannel();
    const apiBackedCollection = collection === 'appeals' || collection === 'meetings' || collection === 'calendar-events' || collection === 'forum-topics' || collection === 'guest-chat' || collection === 'announcements' || collection === 'membershipBudget' || collection === 'targetBudget' || collection === 'contacts' || collection === 'gate-cameras' || collection === 'public-landing' || collection.startsWith('chat:');
    const unsubscribeLive = liveSync.subscribe(collection, listener, this.isStatic && !apiBackedCollection ? 0 : pollMs);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== CROSS_TAB_CHANGE_KEY || !event.newValue) return;
      try {
        if (isCrossTabChange(JSON.parse(event.newValue), collection)) liveSync.notify(collection);
      } catch { /* ignore malformed event */ }
    };
    if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
    return () => {
      unsubscribeLive();
      if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
    };
  }
  async listDocuments():Promise<DocumentRecord[]>{return this.request<DocumentRecord[]>('documents');}
  async uploadDocument(file:File,category='PROTOCOL',title=file.name):Promise<AttachmentMetadata>{
    const extension=file.name.split('.').pop()?.toLowerCase()??'';
    const mimeByExtension:Record<string,string>={pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xls:'application/vnd.ms-excel',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',mp4:'video/mp4',webm:'video/webm'};
    const mimeType=mimeByExtension[extension];
    if(!mimeType)throw new Error('DOCUMENT_EXTENSION_NOT_ALLOWED');
    if(file.type&&file.type!==mimeType)throw new Error('DOCUMENT_MIME_MISMATCH');
    if(file.size<=0||file.size>15*1024*1024)throw new Error('DOCUMENT_SIZE_INVALID');
    const buffer=await file.arrayBuffer();
    const response=await this.request<{documentId:string;version:{createdAt:string;fileName:string;mimeType:string;sizeBytes:number;sha256:string}}>('documents/upload',{method:'POST',body:JSON.stringify({title:title.trim()||file.name,category,fileName:file.name,mimeType,contentBase64:bytesToBase64(new Uint8Array(buffer))})});
    notifyDataChanged('documents');
    return {id:response.documentId,fileName:response.version.fileName,mimeType:response.version.mimeType,sizeBytes:response.version.sizeBytes,sha256:response.version.sha256,createdAt:response.version.createdAt,category};
  }
  async uploadAttachment(file:File,category='PROTOCOL',title=file.name):Promise<AttachmentMetadata>{return this.uploadDocument(file,category,title);}
  async listAttachments():Promise<AttachmentMetadata[]>{const documents=await this.listDocuments();return documents.flatMap(document=>{const version=document.versions[0];return version?[{id:document.id,fileName:version.fileName??document.title,mimeType:version.mimeType??'application/octet-stream',sizeBytes:version.sizeBytes??0,sha256:version.sha256??'',createdAt:version.createdAt,category:document.category}]:[];});}
  async downloadDocument(id:string):Promise<{fileName:string;mimeType:string;blob:Blob}>{const item=await this.request<{fileName:string;mimeType:string;contentBase64:string}>(`documents/${encodeURIComponent(id)}/download`);return {fileName:item.fileName,mimeType:item.mimeType,blob:base64ToBlob(item.contentBase64,item.mimeType)};}
  async getAttachment(id:string):Promise<{fileName:string;mimeType:string;blob:Blob}>{return this.downloadDocument(id);}
  async searchPrivateChatContacts(query:string):Promise<PrivateChatContact[]> {
    if(this.isStatic) throw new Error('PRIVATE_CHAT_REQUIRES_API_MODE');
    return this.request<PrivateChatContact[]>('private-chats/contacts?q='+encodeURIComponent(query));
  }
  async listPrivateConversations():Promise<PrivateChatConversation[]> {
    if(this.isStatic) throw new Error('PRIVATE_CHAT_REQUIRES_API_MODE');
    return this.request<PrivateChatConversation[]>('private-chats');
  }
  async createPrivateConversation(userIds:string[],title?:string):Promise<{id:string;existing?:boolean}> {
    if(this.isStatic) throw new Error('PRIVATE_CHAT_REQUIRES_API_MODE');
    return this.request('private-chats',{method:'POST',body:JSON.stringify({userIds,title})});
  }
  async listPrivateMessages(conversationId:string):Promise<PrivateChatMessage[]> {
    if(this.isStatic) throw new Error('PRIVATE_CHAT_REQUIRES_API_MODE');
    return this.request<PrivateChatMessage[]>('private-chats/'+encodeURIComponent(conversationId)+'/messages?take=80');
  }
  async sendPrivateMessage(conversationId:string,body:string,file?:File,replyToId?:string|null):Promise<unknown> {
    if(this.isStatic) throw new Error('PRIVATE_CHAT_REQUIRES_API_MODE');
    let attachment: {fileName:string;mimeType:string;contentBase64:string}|undefined;
    if(file){
      const extension=file.name.split('.').pop()?.toLowerCase()??'';
      const mimeType=ATTACHMENT_MIME_BY_EXTENSION[extension];
      const allowed=new Set(['image/jpeg','image/png','image/webp','image/gif','application/pdf','text/plain','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
      if(!mimeType||!allowed.has(mimeType))throw new Error('PRIVATE_CHAT_ATTACHMENT_TYPE_INVALID');
      if(file.type&&file.type!==mimeType)throw new Error('ATTACHMENT_MIME_MISMATCH');
      if(file.size<=0||file.size>8*1024*1024)throw new Error('PRIVATE_CHAT_ATTACHMENT_SIZE_INVALID');
      attachment={fileName:file.name,mimeType,contentBase64:bytesToBase64(new Uint8Array(await file.arrayBuffer()))};
    }
    return this.request('private-chats/'+encodeURIComponent(conversationId)+'/messages',{method:'POST',body:JSON.stringify({body,replyToId,attachment})});
  }
  async editPrivateMessage(conversationId:string,messageId:string,body:string):Promise<unknown> {
    if(this.isStatic) throw new Error('PRIVATE_CHAT_REQUIRES_API_MODE');
    return this.request('private-chats/'+encodeURIComponent(conversationId)+'/messages/'+encodeURIComponent(messageId),{method:'PATCH',body:JSON.stringify({body})});
  }
  async deletePrivateMessage(conversationId:string,messageId:string):Promise<unknown> {
    if(this.isStatic) throw new Error('PRIVATE_CHAT_REQUIRES_API_MODE');
    return this.request('private-chats/'+encodeURIComponent(conversationId)+'/messages/'+encodeURIComponent(messageId),{method:'DELETE'});
  }
  async markPrivateConversationRead(conversationId:string):Promise<{lastReadAt:string}> {
    if(this.isStatic) throw new Error('PRIVATE_CHAT_REQUIRES_API_MODE');
    return this.request('private-chats/'+encodeURIComponent(conversationId)+'/read',{method:'POST',body:'{}'});
  }
  async togglePrivateMessageReaction(conversationId:string,messageId:string,emoji:string):Promise<{emoji:string;active:boolean}> {
    if(this.isStatic) throw new Error('PRIVATE_CHAT_REQUIRES_API_MODE');
    return this.request('private-chats/'+encodeURIComponent(conversationId)+'/messages/'+encodeURIComponent(messageId)+'/reactions',{method:'POST',body:JSON.stringify({emoji})});
  }
  async downloadPrivateChatAttachment(conversationId:string,attachmentId:string):Promise<{fileName:string;mimeType:string;blob:Blob}> {
    if(this.isStatic) throw new Error('PRIVATE_CHAT_REQUIRES_API_MODE');
    const item=await this.request<{fileName:string;mimeType:string;contentBase64:string}>('private-chats/'+encodeURIComponent(conversationId)+'/attachments/'+encodeURIComponent(attachmentId)+'/download');
    return {fileName:item.fileName,mimeType:item.mimeType,blob:base64ToBlob(item.contentBase64,item.mimeType)};
  }
  async addPrivateChatMember(conversationId:string,userId:string):Promise<unknown> {
    if(this.isStatic) throw new Error('PRIVATE_CHAT_REQUIRES_API_MODE');
    return this.request('private-chats/'+encodeURIComponent(conversationId)+'/members',{method:'POST',body:JSON.stringify({userId})});
  }
  async removePrivateChatMember(conversationId:string,userId:string):Promise<unknown> {
    if(this.isStatic) throw new Error('PRIVATE_CHAT_REQUIRES_API_MODE');
    return this.request('private-chats/'+encodeURIComponent(conversationId)+'/members/'+encodeURIComponent(userId),{method:'DELETE'});
  }
  async listGuestChatMessages(take=40):Promise<GuestChatMessage[]>{return this.request(`public/guest-chat/messages?take=${Math.min(Math.max(Math.trunc(take),1),80)}`);}
  async sendGuestChatMessage(body:string,captcha:{token?:string;answer?:string;response?:string}):Promise<{id:string;createdAt:string;status:'PENDING';message:string}>{const result=await this.request<{id:string;createdAt:string;status:'PENDING';message:string}>('public/guest-chat/messages',{method:'POST',body:JSON.stringify({body,captcha})});notifyDataChanged('guest-chat');return result;}
  async listChannelMessages(channelSlug='general',take=50):Promise<ChannelChatMessage[]>{return this.request(`chat/${encodeURIComponent(channelSlug)}/messages?take=${Math.min(Math.max(Math.trunc(take),1),100)}`);}
  async sendChannelMessage(channelSlug:string,body:string,replyToId?:string|null):Promise<ChannelChatMessage>{const result=await this.request<ChannelChatMessage>(`chat/${encodeURIComponent(channelSlug)}/messages`,{method:'POST',body:JSON.stringify({body,replyToId})});notifyDataChanged('chat:'+channelSlug);return result;}
  async listForumTopics<T=ForumTopicRecord>():Promise<T[]>{return this.request<T[]>('forum/topics?take=100');}
  async createForumTopic(body:string,category:ForumCategory):Promise<ForumTopicRecord>{const result=await this.request<ForumTopicRecord>('forum/topics',{method:'POST',body:JSON.stringify({body,category})});notifyDataChanged('forum-topics');return result;}
  async updateForumTopic(topicId:string,body:string):Promise<unknown>{const result=await this.request(`forum/topics/${encodeURIComponent(topicId)}`,{method:'PATCH',body:JSON.stringify({body})});notifyDataChanged('forum-topics');return result;}
  async createForumReply(topicId:string,body:string):Promise<unknown>{const result=await this.request(`forum/topics/${encodeURIComponent(topicId)}/replies`,{method:'POST',body:JSON.stringify({body})});notifyDataChanged('forum-topics');return result;}
  async toggleForumTopicLike(topicId:string):Promise<{likesCount:number;likedByMe:boolean}>{const result=await this.request<{likesCount:number;likedByMe:boolean}>(`forum/topics/${encodeURIComponent(topicId)}/like`,{method:'POST',body:'{}'});notifyDataChanged('forum-topics');return result;}
  async requestCallAccess(input:{kind:'CHAT'|'MEETING';channelSlug?:string;conversationId?:string;meetingId?:string}):Promise<CallAccess|{status:'not_configured';message:string}>{return this.request('calls/access',{method:'POST',body:JSON.stringify(input)});}
  async requestPublicGuestCallAccess(input:{roomCode?:string;captcha:{token?:string;answer?:string;response?:string}}):Promise<CallAccess>{return this.request('public/calls/guest-access',{method:'POST',body:JSON.stringify(input)});}
  async readSnapshot<T>(key: string): Promise<T | undefined> { return readOverlay<T>(key); }
  async exportLocal(): Promise<Blob> {
    const entries: Record<string, unknown> = {};
    for (const key of Object.keys(STATIC_FILES)) entries[key] = await readOverlay(key);
    entries.cabinet = await readOverlay('cabinet');
    return new Blob([JSON.stringify({schemaVersion:1, exportedAt:new Date().toISOString(), mode:'static-local', overlays:entries},null,2)],{type:'application/json'});
  }
  async resetLocal(): Promise<void> { await deleteOverlays(); }
}
export const dataAdapter = new DataAdapter();
