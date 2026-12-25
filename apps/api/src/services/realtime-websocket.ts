import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PrismaClient } from '@spk/db';
import { authenticateSession } from '../middleware/session.js';
import { PostgresRealtimeBus, type RealtimeBusEvent } from './realtime-postgres-bus.js';

type SocketLike = import('node:net').Socket;
type Connection = { socket: SocketLike; userId: string; cookie: string; buffer: Buffer; closed: boolean; lastPongAt: number };
const MAX_FRAME_BYTES = 8 * 1024;
const SESSION_RECHECK_MS = 60_000;
const HEARTBEAT_MS = 25_000;
const MAX_CONNECTIONS = 500;
const MAX_CONNECTIONS_PER_USER = 4;

function writeFrame(socket: SocketLike, opcode: number, payload = Buffer.alloc(0)) {
  if (socket.destroyed) return;
  const length = payload.length;
  let header: Buffer;
  if (length < 126) {
    header = Buffer.from([0x80 | opcode, length]);
  } else if (length <= 0xffff) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  socket.write(Buffer.concat([header, payload]));
}

function closeConnection(connection: Connection, code = 1000, reason = 'closed') {
  if (connection.closed) return;
  connection.closed = true;
  const text = Buffer.from(reason.slice(0, 80));
  const payload = Buffer.alloc(2 + text.length);
  payload.writeUInt16BE(code, 0);
  text.copy(payload, 2);
  try { writeFrame(connection.socket, 0x8, payload); } catch { /* socket may already be gone */ }
  connection.socket.end();
}

function rejectUpgrade(socket: SocketLike, status: number, message: string) {
  if (socket.destroyed) return;
  const reason = status === 401 ? 'Unauthorized' : status === 403 ? 'Forbidden' : status === 503 ? 'Service Unavailable' : 'Bad Request';
  socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(message)}\r\n\r\n${message}`);
}

function consumeFrames(connection: Connection, chunk: Buffer) {
  connection.buffer = Buffer.concat([connection.buffer, chunk]);
  while (connection.buffer.length >= 2 && !connection.closed) {
    const first = connection.buffer[0]!;
    const second = connection.buffer[1]!;
    const opcode = first & 0x0f;
    const masked = (second & 0x80) !== 0;
    let length = second & 0x7f;
    let offset = 2;
    if ((first & 0x80) === 0 || !masked) return closeConnection(connection, 1002, 'invalid frame');
    if (length === 126) {
      if (connection.buffer.length < 4) return;
      length = connection.buffer.readUInt16BE(2);
      offset = 4;
    } else if (length === 127) {
      if (connection.buffer.length < 10) return;
      const large = connection.buffer.readBigUInt64BE(2);
      if (large > BigInt(MAX_FRAME_BYTES)) return closeConnection(connection, 1009, 'frame too large');
      length = Number(large);
      offset = 10;
    }
    if (length > MAX_FRAME_BYTES) return closeConnection(connection, 1009, 'frame too large');
    if (connection.buffer.length < offset + 4 + length) return;
    const mask = connection.buffer.subarray(offset, offset + 4);
    const payload = Buffer.from(connection.buffer.subarray(offset + 4, offset + 4 + length));
    connection.buffer = connection.buffer.subarray(offset + 4 + length);
    for (let i = 0; i < payload.length; i++) payload[i] = payload[i]! ^ mask[i % 4]!;
    if (opcode === 0x8) return closeConnection(connection);
    if (opcode === 0x9) writeFrame(connection.socket, 0xA, payload);
    else if (opcode === 0xA) connection.lastPongAt = Date.now();
    else if (opcode !== 0x1) return closeConnection(connection, 1003, 'unsupported frame');
  }
}

export function realtimeCollectionForMutation(method: string, pathname: string): string {
  if (pathname.startsWith('/api/private-chats/')) {
    const conversationId = pathname.split('/')[3] ?? '';
    return conversationId && conversationId !== 'contacts' ? `private-chat:${conversationId}` : 'private-chat-list';
  }
  if (pathname === '/api/private-chats') return 'private-chat-list';
  if (pathname.startsWith('/api/forum')) return 'public-community-forum-v1';
  if (pathname.startsWith('/api/chat/messages/')) return 'public-community-forum-v1';
  if (pathname.startsWith('/api/chat')) return 'public-community-chat-v1';
  if (pathname.startsWith('/api/calendar')) return 'meetings';
  if (pathname.startsWith('/api/documents')) return 'attachments';
  if (pathname.startsWith('/api/appeals')) return 'appeals';
  if (pathname.startsWith('/api/meetings')) return 'meetings';
  if (pathname.startsWith('/api/claims')) return '*';
  if (pathname.startsWith('/api/payments') || pathname.startsWith('/api/receipts')) return '*';
  return '*';
}

export function createRealtimeWebSocketGateway(options: {
  app: FastifyInstance;
  prisma: PrismaClient;
  allowedOrigin: string;
  databaseUrl: string;
}) {
  const connections = new Set<Connection>();
  const timers = new Map<Connection, ReturnType<typeof setInterval>>();
  const server = options.app.server;

  function deliverLocal(collection: string, recipientIds?: Iterable<string>) {
    const recipients = recipientIds ? new Set(recipientIds) : null;
    const payload = Buffer.from(JSON.stringify({ type: 'invalidate', collection, at: Date.now() }));
    for (const connection of connections) {
      if (connection.closed || (recipients && !recipients.has(connection.userId))) continue;
      if (connection.socket.writableLength > 1024 * 1024) {
        closeConnection(connection, 1013, 'client is too slow');
        cleanup(connection);
      } else {
        writeFrame(connection.socket, 0x1, payload);
      }
    }
  }

  function closeUserLocal(userId: string) {
    for (const connection of connections) {
      if (connection.userId === userId) {
        closeConnection(connection, 1008, 'session revoked');
        cleanup(connection);
      }
    }
  }

  function receiveBusEvent(event: RealtimeBusEvent) {
    if (event.type === 'invalidate') deliverLocal(event.collection, event.recipients);
    else if (event.type === 'close-user') closeUserLocal(event.userId);
  }

  const bus = new PostgresRealtimeBus({
    databaseUrl: options.databaseUrl,
    onEvent: receiveBusEvent,
    onStateChange: connected => {
      // Reconcile sockets after a listener reconnect; NOTIFY is intentionally not durable.
      if (connected) deliverLocal('*');
    },
    logger: options.app.log,
  });
  void bus.start();

  async function handleUpgrade(request: import('node:http').IncomingMessage, socket: SocketLike, head: Buffer) {
    let pathname = '';
    try { pathname = new URL(request.url ?? '/', 'http://localhost').pathname; } catch { return; }
    if (pathname !== '/api/realtime') return;
    const origin = request.headers.origin ?? '';
    if (!options.allowedOrigin || origin !== options.allowedOrigin) return rejectUpgrade(socket, 403, 'Origin is not allowed');
    const key = request.headers['sec-websocket-key'];
    if (request.headers.upgrade?.toLowerCase() !== 'websocket' ||
        !String(request.headers.connection ?? '').toLowerCase().split(',').map(value => value.trim()).includes('upgrade') ||
        request.headers['sec-websocket-version'] !== '13' ||
        typeof key !== 'string' || !/^[A-Za-z0-9+/]{22}==$/.test(key)) {
      return rejectUpgrade(socket, 400, 'Invalid WebSocket handshake');
    }
    const cookie = request.headers.cookie ?? '';
    try {
      const fakeRequest = { headers: request.headers, log: options.app.log } as unknown as FastifyRequest;
      const actor = await authenticateSession(options.prisma, fakeRequest);
      if (connections.size >= MAX_CONNECTIONS || [...connections].filter(item => item.userId === actor.userId).length >= MAX_CONNECTIONS_PER_USER) {
        return rejectUpgrade(socket, 503, 'Realtime connection limit reached');
      }
      const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
      socket.write([
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '\r\n',
      ].join('\r\n'));
      const connection: Connection = { socket, userId: actor.userId, cookie, buffer: Buffer.alloc(0), closed: false, lastPongAt: Date.now() };
      connections.add(connection);
      socket.setNoDelay(true);
      socket.on('data', chunk => consumeFrames(connection, chunk));
      socket.on('error', () => cleanup(connection));
      socket.on('close', () => cleanup(connection));
      let lastSessionCheck = Date.now();
      let checkingSession = false;
      const heartbeat = setInterval(async () => {
        if (connection.closed || socket.destroyed) return cleanup(connection);
        if (Date.now() - connection.lastPongAt > HEARTBEAT_MS * 2) {
          closeConnection(connection, 1001, 'heartbeat timeout');
          cleanup(connection);
          return;
        }
        writeFrame(socket, 0x9);
        if (checkingSession || Date.now() - lastSessionCheck < SESSION_RECHECK_MS) return;
        checkingSession = true;
        try {
          const current = { headers: { cookie: connection.cookie }, log: options.app.log } as unknown as FastifyRequest;
          const refreshed = await authenticateSession(options.prisma, current);
          if (refreshed.userId !== connection.userId) {
            closeConnection(connection, 1008, 'session changed');
            cleanup(connection);
          } else {
            lastSessionCheck = Date.now();
          }
        } catch {
          closeConnection(connection, 1008, 'session expired');
          cleanup(connection);
        } finally {
          checkingSession = false;
        }
      }, HEARTBEAT_MS);
      timers.set(connection, heartbeat);
      if (head.length) consumeFrames(connection, head);
    } catch {
      rejectUpgrade(socket, 401, 'A valid API session is required');
    }
  }

  function cleanup(connection: Connection) {
    if (connection.closed) {
      connections.delete(connection);
      const timer = timers.get(connection);
      if (timer) clearInterval(timer);
      timers.delete(connection);
      return;
    }
    connection.closed = true;
    connections.delete(connection);
    const timer = timers.get(connection);
    if (timer) clearInterval(timer);
    timers.delete(connection);
  }

  async function publish(collection: string, recipientIds?: Iterable<string>) {
    const recipients = recipientIds ? [...new Set(recipientIds)] : undefined;
    const sent = await bus.publishInvalidation(collection, recipients);
    if (!sent) deliverLocal(collection, recipients);
  }

  async function closeUser(userId: string) {
    const sent = await bus.closeUser(userId);
    if (!sent) closeUserLocal(userId);
  }

  server.on('upgrade', handleUpgrade);
  return {
    publish,
    closeUser,
    waitUntilConnected: (timeoutMs?: number) => bus.waitUntilConnected(timeoutMs),
    isBusConnected: () => bus.isConnected(),
    closeAll: async () => {
      server.off('upgrade', handleUpgrade);
      for (const connection of connections) {
        closeConnection(connection, 1001, 'server shutdown');
        cleanup(connection);
      }
      await bus.close();
    },
    connectionCount: () => connections.size,
  };
}
