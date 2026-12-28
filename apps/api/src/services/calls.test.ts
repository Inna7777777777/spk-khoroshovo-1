import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { issueCallAccess, issueGuestCallAccess, startCallRecording, stopCallRecording } from './calls.js';

const member = { userId: 'member-1', roles: ['GARDENER_MEMBER'] as const };
const chairman = { userId: 'chairman-1', roles: ['CHAIRMAN'] as const };

describe('LiveKit call authorization and safety', () => {
  it('rejects call-token requests without calls:join before reading media configuration', async () => {
    await assert.rejects(
      () => issueCallAccess({} as never, { userId: 'visitor', roles: [] }, { kind: 'CHAT' }),
      /FORBIDDEN:calls:join/,
    );
  });

  it('does not allow a calls-enabled role without meeting visibility to join a closed meeting by guessing its id', async () => {
    await assert.rejects(
      () => issueCallAccess({} as never, { userId: 'non-member', roles: ['USER_NON_MEMBER'] }, { kind: 'MEETING', meetingId: 'known-meeting-id' }),
      /FORBIDDEN:meetings:read/,
    );
  });

  it('rejects malformed public room codes before accessing LiveKit configuration', async () => {
    await assert.rejects(
      () => issueGuestCallAccess({ roomCode: 'bad code/room' }),
      /INVALID_PUBLIC_ROOM_CODE/,
    );
  });

  it('issues a public guest token by default when the three LiveKit environment variables are present', async () => {
    const keys = ['LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET', 'LIVEKIT_URL'] as const;
    const previous = new Map(keys.map(key => [key, process.env[key]]));
    process.env.LIVEKIT_API_KEY = 'devkey';
    process.env.LIVEKIT_API_SECRET = '01234567890123456789012345678901';
    process.env.LIVEKIT_URL = 'wss://livekit.example.test';
    try {
      const access = await issueGuestCallAccess({});
      assert.equal(access.serverUrl, 'wss://livekit.example.test');
      assert.equal(access.roomName, 'spk-public-consultation');
      assert.equal(access.kind, 'PUBLIC');
      assert.equal(access.expiresInSeconds, 900);
      assert.ok(access.token.length > 0);
    } finally {
      for (const key of keys) {
        const value = previous.get(key);
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('rejects a LiveKit URL with an appended /rtc path to avoid duplicate signaling routes', async () => {
    const keys = ['LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET', 'LIVEKIT_URL'] as const;
    const previous = new Map(keys.map(key => [key, process.env[key]]));
    process.env.LIVEKIT_API_KEY = 'devkey';
    process.env.LIVEKIT_API_SECRET = '01234567890123456789012345678901';
    process.env.LIVEKIT_URL = 'wss://livekit.example.test/rtc';
    try {
      await assert.rejects(() => issueGuestCallAccess({}), /LIVEKIT_URL_INVALID/);
    } finally {
      for (const key of keys) {
        const value = previous.get(key);
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('does not grant recording capability to an ordinary member', async () => {
    await assert.rejects(
      () => startCallRecording({} as never, member, { meetingId: 'meeting-1', recordingConsent: true }),
      /FORBIDDEN:calls:host/,
    );
  });

  it('requires explicit recording consent before accessing meeting or LiveKit services', async () => {
    await assert.rejects(
      () => startCallRecording({} as never, chairman, { meetingId: 'meeting-1', recordingConsent: false }),
      /RECORDING_CONSENT_REQUIRED/,
    );
  });

  it('requires an egress identifier before stopping a recording', async () => {
    await assert.rejects(
      () => stopCallRecording({} as never, chairman, { meetingId: 'meeting-1', egressId: '' }),
      /EGRESS_ID_REQUIRED/,
    );
  });

  it('returns a controlled not-configured error instead of issuing a token when LiveKit is absent', async () => {
    const keys = ['LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET', 'LIVEKIT_URL'] as const;
    const previous = new Map(keys.map(key => [key, process.env[key]]));
    for (const key of keys) delete process.env[key];
    try {
      await assert.rejects(
        () => issueCallAccess({} as never, chairman, { kind: 'CHAT' }),
        /LIVEKIT_CONFIGURATION_MISSING/,
      );
    } finally {
      for (const key of keys) {
        const value = previous.get(key);
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
