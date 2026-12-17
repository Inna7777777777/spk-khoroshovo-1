import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fanOutExternalMessengers, type ExternalMessengerChannel, type FanOutExternalMessengerInput, type SendMessageFn, type MessengerSendResult } from './messengers.js';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const baseInput: FanOutExternalMessengerInput = {
  db: {} as never,
  userId: 'user-1',
  meetingId: 'meeting-1',
  subject: 'Meeting notice',
  text: 'Test notification',
  idempotencyKey: 'notice-1',
};

describe('fanOutExternalMessengers', () => {
  it('returns an empty array and does not send for an empty channel list', async () => {
    let calls = 0;
    const send: SendMessageFn = async () => {
      calls += 1;
      return { channel: 'telegram', status: 'SENT' };
    };

    const results = await fanOutExternalMessengers(
      { ...baseInput, channels: [] },
      send,
    );

    assert.deepEqual(results, []);
    assert.equal(calls, 0);
  });

  it('passes the correct channel and context and sends once per channel', async () => {
    const calls: Array<{ channel: ExternalMessengerChannel; input: FanOutExternalMessengerInput }> = [];
    const send: SendMessageFn = async (channel, input) => {
      calls.push({ channel, input });
      return { channel, status: 'SENT' };
    };

    const results = await fanOutExternalMessengers(
      { ...baseInput, channels: ['telegram', 'whatsapp'] },
      send,
    );

    assert.equal(calls.length, 2);
    assert.deepEqual(calls, [
      { channel: 'telegram', input: baseInput },
      { channel: 'whatsapp', input: baseInput },
    ]);
    assert.deepEqual(results, [
      { channel: 'telegram', status: 'SENT' },
      { channel: 'whatsapp', status: 'SENT' },
    ]);
  });

  it('preserves channel order when sends resolve in reverse order', async () => {
    const deferreds: Record<
      'telegram' | 'whatsapp',
      ReturnType<typeof createDeferred<MessengerSendResult>>
    > = {
      telegram: createDeferred<MessengerSendResult>(),
      whatsapp: createDeferred<MessengerSendResult>(),
    };
    const send: SendMessageFn = (channel) =>
      channel === 'telegram' ? deferreds.telegram.promise : deferreds.whatsapp.promise;

    const resultPromise = fanOutExternalMessengers(
      { ...baseInput, channels: ['telegram', 'whatsapp'] },
      send,
    );

    deferreds.whatsapp.resolve({ channel: 'whatsapp', status: 'SENT' });
    deferreds.telegram.resolve({ channel: 'telegram', status: 'SENT' });

    assert.deepEqual(await resultPromise, [
      { channel: 'telegram', status: 'SENT' },
      { channel: 'whatsapp', status: 'SENT' },
    ]);
  });

  it('normalizes a transport result containing a different channel', async () => {
    const send: SendMessageFn = async () => ({
      channel: 'whatsapp',
      status: 'SENT',
    });

    const results = await fanOutExternalMessengers(
      { ...baseInput, channels: ['telegram'] },
      send,
    );

    assert.deepEqual(results, [{ channel: 'telegram', status: 'SENT' }]);
  });

  it('localizes Error and non-Error rejections to their channels', async () => {
    let call = 0;
    const send: SendMessageFn = async (channel) => {
      call += 1;
      if (call === 1) throw new Error('RATE_LIMIT');
      if (call === 2) throw 'unexpected failure';
      return { channel, status: 'SENT' };
    };

    const results = await fanOutExternalMessengers(
      { ...baseInput, channels: ['telegram', 'whatsapp', 'vk'] },
      send,
    );

    assert.deepEqual(results, [
      { channel: 'telegram', status: 'FAILED', reason: 'RATE_LIMIT' },
      { channel: 'whatsapp', status: 'FAILED', reason: 'MESSENGER_SEND_FAILED' },
      { channel: 'vk', status: 'SENT' },
    ]);
  });

  it('handles a synchronous exception from the send function', async () => {
    const send: SendMessageFn = () => {
      throw new Error('SYNC_FAILURE');
    };

    const results = await fanOutExternalMessengers(
      { ...baseInput, channels: ['telegram'] },
      send,
    );

    assert.deepEqual(results, [
      { channel: 'telegram', status: 'FAILED', reason: 'SYNC_FAILURE' },
    ]);
  });

  it('is not affected when the caller mutates channels while sends are pending', async () => {
    const channels: ExternalMessengerChannel[] = ['telegram', 'whatsapp'];
    const deferred = createDeferred<MessengerSendResult>();
    const started: ExternalMessengerChannel[] = [];
    const send: SendMessageFn = (channel) => {
      started.push(channel);
      return deferred.promise;
    };

    const resultsPromise = fanOutExternalMessengers(
      { ...baseInput, channels },
      send,
    );

    assert.deepEqual(started, ['telegram', 'whatsapp']);
    channels.splice(0, channels.length, 'vk');
    deferred.resolve({ channel: 'telegram', status: 'SENT' });

    assert.deepEqual(await resultsPromise, [
      { channel: 'telegram', status: 'SENT' },
      { channel: 'whatsapp', status: 'SENT' },
    ]);
  });
  it('reports a missing transport result with a stable error code', async () => {
    const send = (async () => undefined) as unknown as SendMessageFn;
    const results = await fanOutExternalMessengers(
      { ...baseInput, channels: ['telegram'] },
      send,
    );

    assert.deepEqual(results, [
      { channel: 'telegram', status: 'FAILED', reason: 'MESSENGER_CHANNEL_RESULT_MISSING' },
    ]);
  });

});
