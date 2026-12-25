import assert from 'node:assert/strict';
import test from 'node:test';
import { createRealtimePushClient } from './realtimePush.ts';

test('push client authenticates through same-origin URL, reconciles visibility and ignores stale sockets', () => {
  const original = {
    document: globalThis.document,
    window: globalThis.window,
    WebSocket: globalThis.WebSocket,
  };
  const instances = [];
  const events = [];
  const states = [];
  const documentStub = {
    visibilityState: 'visible',
    listener: undefined,
    addEventListener(_name, listener) { this.listener = listener; },
    removeEventListener(_name, listener) { if (this.listener === listener) this.listener = undefined; },
  };
  class FakeWebSocket {
    static CLOSING = 2;
    constructor(url) {
      this.url = String(url);
      this.readyState = 0;
      this.onopen = null;
      this.onmessage = null;
      this.onclose = null;
      this.onerror = null;
      instances.push(this);
    }
    close() {
      this.readyState = 3;
      this.onclose?.({});
    }
  }
  try {
    globalThis.document = documentStub;
    globalThis.window = { location: { href: 'https://portal.example/' } };
    globalThis.WebSocket = FakeWebSocket;
    const stop = createRealtimePushClient({
      endpoint: () => '/api/realtime',
      onEvent: event => events.push(event),
      onConnectionChange: connected => states.push(connected),
    });
    assert.equal(instances.length, 1);
    assert.equal(instances[0].url, 'wss://portal.example/api/realtime');
    const first = instances[0];
    first.onopen?.({});
    first.onmessage?.({ data: JSON.stringify({ type: 'invalidate', collection: 'forum' }) });
    assert.equal(states.at(-1), true);
    assert.equal(events[0].collection, 'forum');

    documentStub.visibilityState = 'hidden';
    documentStub.listener?.();
    assert.equal(states.at(-1), false);
    documentStub.visibilityState = 'visible';
    documentStub.listener?.();
    assert.equal(instances.length, 2);
    assert.equal(events.at(-1).collection, '*');

    const statesBeforeStaleClose = states.length;
    first.onclose?.({});
    assert.equal(states.length, statesBeforeStaleClose, 'old socket close must not override the new socket state');
    instances[1].onopen?.({});
    assert.equal(states.at(-1), true);
    stop();
    assert.equal(states.at(-1), false);
  } finally {
    if (original.document === undefined) delete globalThis.document;
    else globalThis.document = original.document;
    if (original.window === undefined) delete globalThis.window;
    else globalThis.window = original.window;
    if (original.WebSocket === undefined) delete globalThis.WebSocket;
    else globalThis.WebSocket = original.WebSocket;
  }
});
