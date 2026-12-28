import assert from 'node:assert/strict';
import { test } from 'node:test';
import { issueMediaMtxToken, verifyMediaMtxRequest } from './mediamtx-auth.js';

const secret = 'test-media-auth-secret-that-is-at-least-32-bytes';
const now = Date.UTC(2026, 11, 27, 12, 0, 0);

test('MediaMTX token grants only the signed camera path and expires', () => {
  const issued = issueMediaMtxToken(secret, 'user-1', 'fire', now);
  assert.equal(verifyMediaMtxRequest(secret, { token: issued.token, action: 'read', path: 'fire', protocol: 'hls' }, now).ok, true);
  assert.equal(verifyMediaMtxRequest(secret, { token: issued.token, action: 'read', path: 'central', protocol: 'hls' }, now).ok, false);
  assert.equal(verifyMediaMtxRequest(secret, { token: issued.token, action: 'publish', path: 'fire', protocol: 'hls' }, now).ok, false);
  assert.equal(verifyMediaMtxRequest(secret, { token: issued.token, action: 'read', path: 'fire', protocol: 'rtsp' }, now).ok, false);
  assert.equal(verifyMediaMtxRequest(secret, { token: issued.token, action: 'read', path: 'fire', protocol: 'webrtc' }, now + 601_000).ok, false);
});

test('MediaMTX token rejects malformed and tampered tokens', () => {
  const issued = issueMediaMtxToken(secret, 'user-1', 'central', now);
  const tampered = issued.token.slice(0, -1) + (issued.token.endsWith('a') ? 'b' : 'a');
  assert.equal(verifyMediaMtxRequest(secret, { token: 'not-a-token', action: 'read', path: 'central', protocol: 'hls' }, now).ok, false);
  assert.equal(verifyMediaMtxRequest(secret, { token: tampered, action: 'read', path: 'central', protocol: 'hls' }, now).ok, false);
});
