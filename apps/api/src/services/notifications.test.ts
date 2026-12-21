import assert from 'node:assert/strict';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createSmtpServer } from 'node:net';
import { after, before, test } from 'node:test';
import { sendExternalNotification } from './notifications.js';

const envKeys = ['NOTIFICATIONS_PROVIDER','NOTIFICATIONS_WEBHOOK_URL','NOTIFICATIONS_WEBHOOK_TOKEN','NOTIFICATIONS_TIMEOUT_MS','NOTIFICATIONS_TO','SMTP_HOST','SMTP_PORT','SMTP_FROM','SMTP_SECURE','SMTP_USER','SMTP_PASSWORD'] as const;
const previous = new Map<string, string | undefined>();
let httpServer: ReturnType<typeof createHttpServer>;
let smtpServer: ReturnType<typeof createSmtpServer>;
let httpUrl = '';
let smtpPort = 0;
let httpMode: 'ok'|'fail'|'delay' = 'ok';
let smtpMode: 'ok'|'fail'|'delay' = 'ok';
let receivedWebhook = '';
let receivedSmtp = '';

before(async () => {
  for (const key of envKeys) previous.set(key, process.env[key]);
  httpServer = createHttpServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    receivedWebhook = Buffer.concat(chunks).toString('utf8');
    if (httpMode === 'delay') { await new Promise(resolve => setTimeout(resolve, 350)); response.end('late'); return; }
    response.statusCode = httpMode === 'fail' ? 503 : 202;
    response.end('accepted');
  });
  await new Promise<void>(resolve => httpServer.listen(0, '127.0.0.1', resolve));
  const httpAddress = httpServer.address();
  if (!httpAddress || typeof httpAddress === 'string') throw new Error('HTTP_TEST_RECEIVER_ADDRESS_MISSING');
  httpUrl = `http://127.0.0.1:${httpAddress.port}/notify`;

  smtpServer = createSmtpServer(socket => {
    const greet = () => socket.write('220 localhost ESMTP test-receiver\r\n');
    if (smtpMode === 'delay') setTimeout(greet, 350); else greet();
    let buffer = '';
    let dataMode = false;
    socket.on('data', chunk => {
      buffer += chunk.toString('utf8');
      let end = buffer.indexOf('\r\n');
      while (end >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (dataMode) {
          if (line === '.') { dataMode = false; socket.write('250 queued\r\n'); }
          else receivedSmtp += line + '\n';
        } else if (/^(EHLO|HELO)/i.test(line)) socket.write('250-localhost\r\n250 SIZE 1000000\r\n');
        else if (/^RCPT TO/i.test(line) && smtpMode === 'fail') socket.write('550 recipient rejected\r\n');
        else if (/^(MAIL FROM|RCPT TO|RSET)/i.test(line)) socket.write('250 ok\r\n');
        else if (/^DATA/i.test(line)) { dataMode = true; socket.write('354 end with dot\r\n'); }
        else if (/^QUIT/i.test(line)) { socket.write('221 bye\r\n'); socket.end(); }
        else socket.write('250 ok\r\n');
        end = buffer.indexOf('\r\n');
      }
    });
  });
  await new Promise<void>(resolve => smtpServer.listen(0, '127.0.0.1', resolve));
  const smtpAddress = smtpServer.address();
  if (!smtpAddress || typeof smtpAddress === 'string') throw new Error('SMTP_TEST_RECEIVER_ADDRESS_MISSING');
  smtpPort = smtpAddress.port;
});

after(async () => {
  for (const key of envKeys) {
    const value = previous.get(key);
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  await Promise.all([
    new Promise<void>((resolve, reject) => httpServer.close(error => error ? reject(error) : resolve())),
    new Promise<void>((resolve, reject) => smtpServer.close(error => error ? reject(error) : resolve())),
  ]);
});

test('webhook receiver accepts event payload with no credentials or extra personal data', async () => {
  Object.assign(process.env, { NOTIFICATIONS_PROVIDER: 'webhook', NOTIFICATIONS_WEBHOOK_URL: httpUrl, NOTIFICATIONS_WEBHOOK_TOKEN: 'test-secret', NOTIFICATIONS_TIMEOUT_MS: '1000' });
  httpMode = 'ok';
  const result = await sendExternalNotification({ event: 'registration.submitted', entityId: 'request-123', summary: 'Заявка подана; телефон +79990000000; email member@example.org' });
  assert.deepEqual(result, [{ channel: 'webhook', status: 'sent' }]);
  assert.match(receivedWebhook, /registration\.submitted/);
  assert.doesNotMatch(receivedWebhook, /79990000000|test-secret|member@example/);
});

test('webhook receiver refusal and timeout are reported without throwing', async () => {
  process.env.NOTIFICATIONS_PROVIDER = 'webhook';
  process.env.NOTIFICATIONS_WEBHOOK_URL = httpUrl;
  process.env.NOTIFICATIONS_TIMEOUT_MS = '100';
  httpMode = 'fail';
  assert.deepEqual(await sendExternalNotification({ event: 'security.incident', summary: 'test failure' }), [{ channel: 'webhook', status: 'failed' }]);
  httpMode = 'delay';
  assert.deepEqual(await sendExternalNotification({ event: 'security.incident', summary: 'test timeout' }), [{ channel: 'webhook', status: 'failed' }]);
});

test('local SMTP receiver accepts an event without changing the caller transaction outcome', async () => {
  Object.assign(process.env, {
    NOTIFICATIONS_PROVIDER: 'smtp', NOTIFICATIONS_TO: 'ops@example.invalid',
    SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtpPort), SMTP_FROM: 'spk@example.invalid',
    SMTP_SECURE: 'false', SMTP_USER: '', SMTP_PASSWORD: '', NOTIFICATIONS_TIMEOUT_MS: '1000',
  });
  receivedSmtp = '';
  const result = await sendExternalNotification({ event: 'registration.decided', entityId: 'appointment-1', summary: 'Решение по заявке принято' });
  assert.deepEqual(result, [{ channel: 'smtp', status: 'sent' }]);
  const encodedBody = receivedSmtp.split('\n\n').slice(1).join('\n\n').replace(/\s/g, '');
  assert.match(Buffer.from(encodedBody, 'base64').toString('utf8'), /registration\.decided/);
});

test('local SMTP receiver refusal and greeting timeout are isolated delivery failures', async () => {
  Object.assign(process.env, {
    NOTIFICATIONS_PROVIDER: 'smtp', NOTIFICATIONS_TO: 'ops@example.invalid',
    SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtpPort), SMTP_FROM: 'spk@example.invalid',
    SMTP_SECURE: 'false', SMTP_USER: '', SMTP_PASSWORD: '', NOTIFICATIONS_TIMEOUT_MS: '100',
  });
  smtpMode = 'fail';
  assert.deepEqual(await sendExternalNotification({ event: 'security.incident', summary: 'SMTP refusal' }), [{ channel: 'smtp', status: 'failed' }]);
  smtpMode = 'delay';
  assert.deepEqual(await sendExternalNotification({ event: 'security.incident', summary: 'SMTP timeout' }), [{ channel: 'smtp', status: 'failed' }]);
  smtpMode = 'ok';
});
