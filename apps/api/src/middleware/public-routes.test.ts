import test from 'node:test';
import assert from 'node:assert/strict';
import { isPublicRoute } from './public-routes.js';

test('explicit public read-only routes are available to guests', () => {
  for (const path of [
    '/api/public/landing',
    '/api/weather',
    '/api/forum/topics',
    '/api/public/guest-chat/messages',
    '/api/health',
    '/api/ready',
    '/health',
    '/ready',
  ]) {
    assert.equal(isPublicRoute('GET', path), true, path);
  }
});

test('public endpoints do not make unlisted methods public', () => {
  assert.equal(isPublicRoute('POST', '/api/public/landing'), false);
  assert.equal(isPublicRoute('DELETE', '/api/forum/topics'), false);
  assert.equal(isPublicRoute('PATCH', '/api/public/guest-chat/messages'), false);
  assert.equal(isPublicRoute('POST', '/api/public/guest-chat/messages'), false);
  assert.equal(isPublicRoute('POST', '/api/public/calls/guest-access'), true);
  assert.equal(isPublicRoute('POST', '/api/public/ai/assistant'), true);
  assert.equal(isPublicRoute('GET', '/api/public/ai/assistant'), false);
  assert.equal(isPublicRoute('GET', '/api/public/calls/guest-access'), false);
  assert.equal(isPublicRoute('POST', '/api/internal/mediamtx-auth'), true);
  assert.equal(isPublicRoute('GET', '/api/internal/mediamtx-auth'), false);
  assert.equal(isPublicRoute('GET', '/api/internal/mediamtx-gateway-auth'), false);
});

test('protected resources and unreviewed public-prefix routes remain protected', () => {
  for (const path of [
    '/api/documents',
    '/api/documents/upload',
    '/api/portal/gate-cameras',
    '/api/admin/users',
    '/api/private-chat/conversations',
    '/api/public/announcements',
    '/api/public/meetings',
    '/api/public/infrastructure',
    '/api/public/access-points',
    '/api/public/messengers',
    '/api/public/future-feature',
    '/api/payments/mock/checkout',
    '/api/payments/mock/complete',
  ]) {
    assert.equal(isPublicRoute('GET', path), false, path);
  }
});

test('guest chat is read-only for guests; verified webhook methods are explicitly allowed', () => {
  assert.equal(isPublicRoute('POST', '/api/webhooks/max'), true);
  assert.equal(isPublicRoute('GET', '/api/webhooks/whatsapp'), true);
  assert.equal(isPublicRoute('POST', '/api/payments/provider/webhook'), true);
});
