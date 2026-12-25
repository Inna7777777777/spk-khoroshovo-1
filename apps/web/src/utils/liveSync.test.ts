import assert from 'node:assert/strict';
import test from 'node:test';
import { createLiveSyncHub } from './liveSync.ts';

test('shares one polling timer for subscribers of the same collection', () => {
  let nextId = 0;
  const timers = new Map<number, { callback: () => void; delay: number }>();
  const hub = createLiveSyncHub({
    setIntervalFn: (callback, delay) => { const id = ++nextId; timers.set(id, { callback, delay }); return id as unknown as ReturnType<typeof setInterval>; },
    clearIntervalFn: timer => { timers.delete(timer as unknown as number); },
  });
  let first = 0;
  let second = 0;
  const stopFirst = hub.subscribe('forum', () => first++, 15_000);
  const stopSecond = hub.subscribe('forum', () => second++, 5_000);
  assert.equal(timers.size, 1);
  assert.equal([...timers.values()][0]?.delay, 5_000);
  [...timers.values()][0]?.callback();
  assert.equal(first, 1);
  assert.equal(second, 1);
  stopSecond();
  assert.equal(timers.size, 1);
  assert.equal([...timers.values()][0]?.delay, 15_000);
  stopFirst();
  assert.equal(timers.size, 0);
  assert.equal(hub.subscriberCount('forum'), 0);
});

test('manual notifications reach subscribers without waiting for polling', () => {
  const hub = createLiveSyncHub({ setIntervalFn: () => 1 as unknown as ReturnType<typeof setInterval>, clearIntervalFn: () => undefined });
  let calls = 0;
  const stop = hub.subscribe('documents', () => calls++, 0);
  hub.notify('documents');
  assert.equal(calls, 1);
  assert.equal(hub.subscriberCount('documents'), 1);
  stop();
});

test('pauses polling callbacks while the document is inactive', () => {
  let active = false;
  let callback: (() => void) | undefined;
  const hub = createLiveSyncHub({
    setIntervalFn: cb => { callback = cb; return 1 as unknown as ReturnType<typeof setInterval>; },
    clearIntervalFn: () => undefined,
    isActive: () => active,
  });
  let calls = 0;
  const stop = hub.subscribe('payments', () => calls++, 1_000);
  callback?.();
  assert.equal(calls, 0);
  active = true;
  callback?.();
  assert.equal(calls, 1);
  stop();
});
