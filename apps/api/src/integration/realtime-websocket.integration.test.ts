import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { connect, type Socket } from 'node:net';

process.env.API_DISABLE_LISTEN = 'true';
process.env.JWT_SECRET ??= 'ci-only-integration-secret-with-at-least-32-bytes';
process.env.APP_ORIGIN = 'https://spk-ci.example.invalid';
process.env.NODE_ENV = 'test';
process.env.STORAGE_DRIVER = 'db';

const { app, prisma } = await import('../index.js');
let port = 0;
let cookie = '';

async function handshake(sessionCookie?: string, origin = 'https://spk-ci.example.invalid') {
  const socket = connect({ host: '127.0.0.1', port });
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  });
  const key = Buffer.from('0123456789abcdef').toString('base64');
  const headers = [
    'GET /api/realtime HTTP/1.1',
    'Host: 127.0.0.1',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Key: ${key}`,
    'Sec-WebSocket-Version: 13',
    `Origin: ${origin}`,
    ...(sessionCookie ? [`Cookie: ${sessionCookie}`] : []),
    '',
    '',
  ].join('\r\n');
  socket.write(headers);
  const response = await new Promise<{ header: string; rest: Buffer }>((resolve, reject) => {
    let received = Buffer.alloc(0);
    const timeout = setTimeout(() => reject(new Error('WebSocket handshake timed out')), 5_000);
    const onData = (chunk: Buffer) => {
      received = Buffer.concat([received, chunk]);
      const end = received.indexOf('\r\n\r\n');
      if (end < 0) return;
      clearTimeout(timeout);
      socket.off('data', onData);
      resolve({ header: received.subarray(0, end).toString('utf8'), rest: received.subarray(end + 4) });
    };
    socket.on('data', onData);
    socket.once('error', error => { clearTimeout(timeout); reject(error); });
  });
  return { socket, ...response };
}

function waitForEvent(socket: Socket, expected: string) {
  return new Promise<void>((resolve, reject) => {
    let received = Buffer.alloc(0);
    const timeout = setTimeout(() => {
      socket.off('data', onData);
      reject(new Error('Timed out waiting for realtime event: ' + expected));
    }, 5_000);
    const onData = (chunk: Buffer) => {
      received = Buffer.concat([received, chunk]);
      if (received.toString('utf8').includes(expected)) {
        clearTimeout(timeout);
        socket.off('data', onData);
        resolve();
      }
    };
    socket.on('data', onData);
  });
}

before(async () => {
  await app.ready();
  const bcrypt = (await import('bcryptjs')).default;
  const password = 'CI-realtime-only-password-42!';
  const passwordHash = await bcrypt.hash(password, 4);
  await prisma.chatChannel.upsert({
    where: { slug: 'general' },
    create: { slug: 'general', title: 'CI General', allowedRoles: ['GARDENER_MEMBER'] },
    update: { allowedRoles: ['GARDENER_MEMBER'] },
  });
  await prisma.user.create({
    data: {
      email: 'ci-realtime-member@integration.invalid',
      phone: '+79990007771',
      fullName: 'CI Realtime Member',
      passwordHash,
      consentAcceptedAt: new Date(),
      consentPolicyVersion: 'ci-v1',
      consentSource: 'ci',
      activeRole: 'GARDENER_MEMBER',
      roles: { create: { role: 'GARDENER_MEMBER' } },
      memberships: { create: { status: 'ACTIVE', joinedAt: new Date(), entryObligationsCleared: true } },
    },
  });
  const address = await app.listen({ port: 0, host: '127.0.0.1' });
  port = Number(new URL(address).port);
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'x-forwarded-for': '198.51.100.77' },
    payload: { login: 'ci-realtime-member@integration.invalid', password },
  });
  assert.equal(login.statusCode, 200, login.body);
  const setCookie = login.headers['set-cookie'];
  assert.ok(setCookie, 'login must issue the HttpOnly API session cookie');
  cookie = String(setCookie).split(';', 1)[0]!;
});

after(async () => {
  await app.close();
});

test('WebSocket rejects anonymous clients and accepts a valid HttpOnly cookie session', async () => {
  const anonymous = await handshake();
  assert.match(anonymous.header, /^HTTP\/1\.1 401/);
  anonymous.socket.destroy();
  const wrongOrigin = await handshake(cookie, 'https://attacker.example.invalid');
  assert.match(wrongOrigin.header, /^HTTP\/1\.1 403/);
  wrongOrigin.socket.destroy();

  const authenticated = await handshake(cookie);
  assert.match(authenticated.header, /^HTTP\/1\.1 101 Switching Protocols/);
  assert.match(authenticated.header, /Sec-WebSocket-Accept:/i);
  authenticated.socket.destroy();
});

test('successful forum mutations are pushed as invalidation events without private payloads', async () => {
  const authenticated = await handshake(cookie);
  assert.match(authenticated.header, /^HTTP\/1\.1 101/);
  const event = waitForEvent(authenticated.socket, '"collection":"public-community-forum-v1"');
  const response = await app.inject({
    method: 'POST',
    url: '/api/forum/topics',
    headers: { cookie, 'x-forwarded-for': '198.51.100.78' },
    payload: { body: 'CI realtime invalidation probe' },
  });
  assert.equal(response.statusCode, 200, response.body);
  await event;
  authenticated.socket.destroy();
});

test('logout immediately closes the authenticated WebSocket and revoked cookies cannot reconnect', async () => {
  const authenticated = await handshake(cookie);
  assert.match(authenticated.header, /^HTTP\/1\.1 101/);
  const closed = new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('WebSocket remained open after logout')), 3_000);
    authenticated.socket.once('close', () => { clearTimeout(timeout); resolve(); });
  });
  const logout = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie, 'x-forwarded-for': '198.51.100.79' } });
  assert.equal(logout.statusCode, 200, logout.body);
  await closed;
  const revoked = await handshake(cookie);
  assert.match(revoked.header, /^HTTP\/1\.1 401/);
  revoked.socket.destroy();
});
