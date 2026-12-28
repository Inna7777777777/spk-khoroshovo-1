import { randomUUID } from 'node:crypto';
import { AccessToken, EncodedFileOutput, EgressClient, RoomServiceClient } from 'livekit-server-sdk';
import type { PrismaClient } from '@spk/db';
import { appendAuditLog } from '@spk/audit';
import { requirePermission, type AuthenticatedActor } from './authorization.js';

type CallRequest = { kind: 'CHAT' | 'MEETING'; channelSlug?: string; conversationId?: string; meetingId?: string };
type CallAccess = { serverUrl: string; token: string; roomName: string; kind: 'CHAT' | 'MEETING'; host: boolean };
type RecordingResult = { egressId: string; roomName: string };

function livekitConfig() {
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  const serverUrl = process.env.LIVEKIT_URL;
  if (!apiKey || !apiSecret || !serverUrl) throw new Error('LIVEKIT_CONFIGURATION_MISSING');
  if (Buffer.byteLength(apiSecret, 'utf8') < 32) throw new Error('LIVEKIT_API_SECRET_TOO_SHORT');
  let parsedUrl: URL;
  try { parsedUrl = new URL(serverUrl); } catch { throw new Error('LIVEKIT_URL_INVALID'); }
  if (!['wss:', 'ws:'].includes(parsedUrl.protocol) || !parsedUrl.hostname || (parsedUrl.pathname !== '/' && parsedUrl.pathname !== '') || parsedUrl.search || parsedUrl.hash) {
    throw new Error('LIVEKIT_URL_INVALID');
  }
  const publicHttpUrl = (parsedUrl.protocol === 'wss:' ? 'https://' : 'http://') + parsedUrl.host;
  const internalUrl = process.env.LIVEKIT_INTERNAL_URL?.trim();
  let httpUrl = publicHttpUrl;
  if (internalUrl) {
    let internal: URL;
    try { internal = new URL(internalUrl); } catch { throw new Error('LIVEKIT_INTERNAL_URL_INVALID'); }
    if (!['http:', 'https:'].includes(internal.protocol) || !internal.hostname || internal.pathname !== '/' || internal.search || internal.hash) {
      throw new Error('LIVEKIT_INTERNAL_URL_INVALID');
    }
    httpUrl = internal.origin;
  }
  return { apiKey, apiSecret, serverUrl, httpUrl };
}

export async function checkLiveKitConnection(): Promise<void> {
  const config = livekitConfig();
  const rooms = new RoomServiceClient(config.httpUrl, config.apiKey, config.apiSecret);
  await rooms.listRooms([]);
}

function roomNameSafe(value: string) {
  if (!/^[a-zA-Z0-9_-]{1,120}$/.test(value)) throw new Error('INVALID_LIVEKIT_ROOM');
  return value;
}

async function ensureRoom(db: PrismaClient, roomName: string, ip?: string, actorId?: string, maxParticipants = 100) {
  const config = livekitConfig();
  const rooms = new RoomServiceClient(config.httpUrl, config.apiKey, config.apiSecret);
  const existing = await rooms.listRooms([roomName]);
  if (existing.length) return;
  await rooms.createRoom({ name: roomName, emptyTimeout: 300, maxParticipants });
  await appendAuditLog(db, { actorId, action: 'CALL_ROOM_CREATED', entity: 'LiveKitRoom', entityId: roomName, meta: { roomName }, ip });
}
export async function issueCallAccess(db: PrismaClient, actor: AuthenticatedActor, input: CallRequest, ip?: string): Promise<CallAccess> {
  requirePermission(actor, 'calls:join');
  if (input.kind === 'MEETING') requirePermission(actor, 'meetings:read');
  const config = livekitConfig();
  let roomName: string;
  let host = false;
  if (input.kind === 'CHAT') {
    requirePermission(actor, 'chat:use');
    if (input.conversationId) {
      const membership = await db.privateConversationMember.findUnique({
        where: { conversationId_userId: { conversationId: input.conversationId, userId: actor.userId } },
        select: { conversationId: true },
      });
      if (!membership) throw new Error('PRIVATE_CHAT_NOT_FOUND');
      if (!/^[a-zA-Z0-9_-]{1,80}$/.test(input.conversationId)) throw new Error('INVALID_PRIVATE_CHAT');
      roomName = roomNameSafe('spk-private-' + input.conversationId);
    } else {
      const slug = input.channelSlug ?? 'general';
      if (!/^[a-z0-9_-]{1,80}$/.test(slug)) throw new Error('INVALID_CHAT_CHANNEL');
      const channel = await db.chatChannel.findUnique({ where: { slug }, select: { slug: true, allowedRoles: true } });
      if (!channel || !actor.roles.some((role) => channel.allowedRoles.includes(role))) throw new Error('CHAT_CHANNEL_FORBIDDEN');
      roomName = roomNameSafe('spk-chat-' + channel.slug);
    }
  } else if (input.kind === 'MEETING') {
    if (!input.meetingId) throw new Error('MEETING_ID_REQUIRED');
    const meeting = await db.meeting.findUnique({ where: { id: input.meetingId }, select: { id: true, livekitRoom: true } });
    if (!meeting) throw new Error('MEETING_NOT_FOUND');
    if (!meeting.livekitRoom) throw new Error('MEETING_LIVEKIT_ROOM_NOT_CONFIGURED');
    roomName = roomNameSafe(meeting.livekitRoom);
    host = (await import('@spk/permissions')).hasPermission(actor.roles, 'calls:host');
  } else {
    throw new Error('INVALID_CALL_KIND');
  }
  await ensureRoom(db, roomName, ip, actor.userId);
  if (input.kind === 'CHAT' && input.conversationId) await appendAuditLog(db, { actorId: actor.userId, action: 'PRIVATE_CHAT_CALL_JOINED', entity: 'PrivateConversation', entityId: input.conversationId, meta: { roomName }, ip });
  const token = new AccessToken(config.apiKey, config.apiSecret, { identity: actor.userId, ttl: '20m' });
  token.addGrant({ roomJoin: true, room: roomName, canPublish: true, canSubscribe: true, canPublishData: true, ...(host ? { roomAdmin: true } : {}) });
  if (host && input.kind === 'MEETING') {
    await appendAuditLog(db, { actorId: actor.userId, action: 'CALL_MEETING_HOST_JOINED', entity: 'Meeting', entityId: input.meetingId!, meta: { roomName }, ip });
  }
  return { serverUrl: config.serverUrl, token: await token.toJwt(), roomName, kind: input.kind, host };
}


export async function issueGuestCallAccess(input: { roomCode?: string }) {
  const suppliedCode = (input.roomCode ?? '').trim().toUpperCase();
  if (suppliedCode && !/^[A-Z0-9_-]{4,32}$/.test(suppliedCode)) throw new Error('INVALID_PUBLIC_ROOM_CODE');
  const config = livekitConfig();
  const roomName = roomNameSafe(suppliedCode ? 'spk-public-' + suppliedCode.toLowerCase() : 'spk-public-consultation');
  // LiveKit creates a room automatically when the first participant joins.
  // Guest access must not depend on the RoomService HTTP API being reachable;
  // the three LiveKit credentials are sufficient to mint a short-lived join token.
  const token = new AccessToken(config.apiKey, config.apiSecret, { identity: 'guest-' + randomUUID(), ttl: '15m' });
  token.addGrant({ roomJoin: true, room: roomName, canPublish: true, canSubscribe: true, canPublishData: true });
  return { serverUrl: config.serverUrl, token: await token.toJwt(), roomName, kind: 'PUBLIC' as const, host: false, expiresInSeconds: 900 };
}

export async function startCallRecording(db: PrismaClient, actor: AuthenticatedActor, input: { meetingId: string; recordingConsent?: boolean }, ip?: string): Promise<RecordingResult> {
  requirePermission(actor, 'calls:host');
  requirePermission(actor, 'calls:record');
  if (input.recordingConsent !== true) throw new Error('RECORDING_CONSENT_REQUIRED');
  const meeting = await db.meeting.findUnique({ where: { id: input.meetingId }, select: { id: true, livekitRoom: true } });
  if (!meeting) throw new Error('MEETING_NOT_FOUND');
  if (!meeting.livekitRoom) throw new Error('MEETING_LIVEKIT_ROOM_NOT_CONFIGURED');
  const roomName = roomNameSafe(meeting.livekitRoom);
  const config = livekitConfig();
  const egress = new EgressClient(config.httpUrl, config.apiKey, config.apiSecret);
  const safeId = input.meetingId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileOutput = new EncodedFileOutput({ filepath: `/recordings/meeting-${safeId}-${Date.now()}.mp4` });
  const info = await egress.startRoomCompositeEgress(roomName, { file: fileOutput });
  const egressId = (info as { egressId?: string }).egressId;
  if (!egressId) throw new Error('LIVEKIT_EGRESS_ID_MISSING');
  await appendAuditLog(db, { actorId: actor.userId, action: 'CALL_RECORDING_STARTED', entity: 'Meeting', entityId: meeting.id, meta: { roomName, egressId, recordingConsent: true }, ip });
  return { egressId, roomName };
}

export async function stopCallRecording(db: PrismaClient, actor: AuthenticatedActor, input: { meetingId: string; egressId: string }, ip?: string) {
  requirePermission(actor, 'calls:host');
  requirePermission(actor, 'calls:record');
  if (!input.egressId) throw new Error('EGRESS_ID_REQUIRED');
  const meeting = await db.meeting.findUnique({ where: { id: input.meetingId }, select: { id: true, livekitRoom: true } });
  if (!meeting) throw new Error('MEETING_NOT_FOUND');
  if (!meeting.livekitRoom) throw new Error('MEETING_LIVEKIT_ROOM_NOT_CONFIGURED');
  const config = livekitConfig();
  const egress = new EgressClient(config.httpUrl, config.apiKey, config.apiSecret);
  await egress.stopEgress(input.egressId);
  await appendAuditLog(db, { actorId: actor.userId, action: 'CALL_RECORDING_STOPPED', entity: 'Meeting', entityId: meeting.id, meta: { roomName: meeting.livekitRoom, egressId: input.egressId }, ip });
  return { stopped: true, egressId: input.egressId };
}
