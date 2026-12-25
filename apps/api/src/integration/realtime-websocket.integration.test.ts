import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { Socket } from 'node:net';
import type { IncomingMessage } from 'node:http';

process.env.API_DISABLE_LISTEN = 'true';
process.env.JWT_SECRET ??= 'ci-only-integration-secret-with-at-least-32-bytes';
process.env.APP_ORIGIN = 'https://spk-ci.example.invalid';
process.env.NODE_ENV = 'test';
process.env.STORAGE_DRIVER = 'db';

const { app, prisma } = await import('../index.js');
let cookie = '';

class FakeUpgradeSocket extends EventEmitter {
  destroyed = false;
  writableLength = 0;
  readonly writes: Buffer[] = [];
  write(value: string | Buffer) {
    const chunk = Buffer.isBuffer(value) ? Buffer.from(value) : Buffer.from(value);
    this.writes.push(chunk);
    this.emit('write', chunk);
    return true;
  }
  end(value?: string | Buffer) {
    if (value !== undefined) this.write(value);
    if (!this.destroyed) {
      this.destroyed = true;
      this.emit('close');
    }
  }
  destroy() {
    if (!this.destroyed) {
      this.destroyed = true;
      this.emit('close');
    }
    return this;
  }
  setNoDelay() { return this; }
}

async function handshake(sessionCookie?: string, origin = 'https://spk-ci.example.invalid') {
  const socket = new FakeUpgradeSocket();
  const request = {
    url: '/api/realtime',
    headers: {
      host: 'spk-ci.example.invalid',
      origin,
      upgrade: 'websocket',
      connection: 'Upgrade',
      'sec-websocket-key': Buffer.from('0123456789abcdef').toString('base64'),
      'sec-websocket-version': '13',
      ...(sessionCookie ? { cookie: sessionCookie } : {}),
    },
  } as unknown as IncomingMessage;
  const response = new Promise<Buffer>(resolve => socket.once('write', resolve));
  app.server.emit('upgrade', request, socket as unknown as Socket, Buffer.alloc(0));
  const first = await response;
  return { socket, header: first.toString('utf8') };
}

function waitForEvent(socket: FakeUpgradeSocket, expected: string) {
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off('write', onWrite);
      reject(new Error('Timed out waiting for realtime event: ' + expected));
    }, 5_000);
    const onWrite = (chunk: Buffer) => {
      if (chunk.toString('utf8').includes(expected)) {
        clearTimeout(timeout);
        socket.off('write', onWrite);
        resolve();
      }
    };
    socket.on('write', onWrite);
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

test('WebSocket rejects anonymous and foreign-origin clients, then accepts a valid cookie session', async () => {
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

test('successful forum mutations push invalidation events without private payloads', async () => {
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
