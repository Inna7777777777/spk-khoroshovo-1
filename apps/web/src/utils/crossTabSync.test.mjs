import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createCrossTabChange, isCrossTabChange, publishCrossTabChange, CROSS_TAB_CHANGE_KEY } from './crossTabSync.ts';

class ChannelHub {
  listeners = new Set();
  connect() { const hub=this; return { postMessage(value) { for (const fn of hub.listeners) fn({data:value}); }, addEventListener(_type,fn) { hub.listeners.add(fn); }, removeEventListener(_type,fn) { hub.listeners.delete(fn); } }; }
}
class StorageHub {
  values = new Map(); listeners = new Set();
  connect() { const hub=this; return { setItem(key,value) { hub.values.set(key,value); for (const fn of hub.listeners) fn({key,newValue:value}); }, getItem(key) { return hub.values.get(key) ?? null; }, addEventListener(_type,fn) { hub.listeners.add(fn); }, removeEventListener(_type,fn) { hub.listeners.delete(fn); } }; }
}

describe('static registration cross-tab signals', () => {
  it('publishes one durable change signal to BroadcastChannel and storage listeners', () => {
    const hub = new ChannelHub(), storage = new StorageHub();
    const channelA = hub.connect(), channelB = hub.connect();
    const storageA = storage.connect(), storageB = storage.connect();
    const received = [];
    channelB.addEventListener('message', event => { if (isCrossTabChange(event.data, 'registration-requests')) received.push('broadcast'); });
    storageB.addEventListener('storage', event => { if (event.key === CROSS_TAB_CHANGE_KEY && isCrossTabChange(JSON.parse(event.newValue), 'registration-requests')) received.push('storage'); });
    const payload = createCrossTabChange('registration-requests', 12345);
    publishCrossTabChange(payload, channelA, storageA);
    assert.deepEqual(received.sort(), ['broadcast','storage']);
    assert.deepEqual(JSON.parse(storageB.getItem(CROSS_TAB_CHANGE_KEY)), payload);
    assert.equal(isCrossTabChange({collection:'other',changedAt:12345}, 'registration-requests'), false);
  });
});
