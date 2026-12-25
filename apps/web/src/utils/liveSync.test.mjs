import assert from 'node:assert/strict';
import test from 'node:test';
import { createLiveSyncHub } from './liveSync.ts';

test('shares one polling timer for subscribers of the same collection', () => {
  let nextId = 0;
  const timers = new Map();
  const hub = createLiveSyncHub({
    setIntervalFn: (callback, delay) => { const id = ++nextId; timers.set(id, { callback, delay }); return id; },
    clearIntervalFn: timer => { timers.delete(timer); },
  });
  let first = 0;
  let second = 0;
  const stopFirst = hub.subscribe('forum', () => first++, 15_000);
  const stopSecond = hub.subscribe('forum', () => second++, 5_000);
  assert.equal(timers.size, 1);
  assert.equal([...timers.values()][0].delay, 5_000);
  [...timers.values()][0].callback();
  assert.equal(first, 1);
  assert.equal(second, 1);
  stopSecond();
  assert.equal(timers.size, 1);
  assert.equal([...timers.values()][0].delay, 15_000);
  stopFirst();
  assert.equal(timers.size, 0);
  assert.equal(hub.subscriberCount('forum'), 0);
});

test('manual notifications reach subscribers without waiting for polling', () => {
  const hub = createLiveSyncHub({ setIntervalFn: () => 1, clearIntervalFn: () => undefined });
  let calls = 0;
  const stop = hub.subscribe('documents', () => calls++, 0);
  hub.notify('documents');
  assert.equal(calls, 1);
  assert.equal(hub.subscriberCount('documents'), 1);
  stop();
});

test('pauses polling callbacks while the document is inactive', () => {
  let active = false;
  let callback;
  const hub = createLiveSyncHub({
    setIntervalFn: cb => { callback = cb; return 1; },
    clearIntervalFn: () => undefined,
    isActive: () => active,
  });
  let calls = 0;
  const stop = hub.subscribe('payments', () => calls++, 1_000);
  callback();
  assert.equal(calls, 0);
  active = true;
  callback();
  assert.equal(calls, 1);
  stop();
});

test('push connection pauses polling and disconnect reconciles subscribers before fallback polling', () => {
  const timers = new Map();
  let nextId = 0;
  const hub = createLiveSyncHub({
    setIntervalFn: (callback, delay) => { const id = ++nextId; timers.set(id, { callback, delay }); return id; },
    clearIntervalFn: id => timers.delete(id),
  });
  let forum = 0;
  let chat = 0;
  hub.subscribe('forum', () => forum++, 5_000);
  hub.subscribe('chat', () => chat++, 5_000);
  hub.setPushConnected(true);
  for (const timer of timers.values()) timer.callback();
  assert.equal(forum, 0);
  assert.equal(chat, 0);
  hub.setPushConnected(false);
  assert.equal(forum, 1);
  assert.equal(chat, 1);
  for (const timer of timers.values()) timer.callback();
  assert.equal(forum, 2);
  assert.equal(chat, 2);
});
