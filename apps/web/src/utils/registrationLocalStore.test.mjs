import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createLocalRegistrationStore } from '../lib/registrationLocalStore.ts';

describe('static local registration persistence', () => {
  it('persists the request, demo codes, verification flags and ADMIN decision through shared storage', async () => {
    const values = new Map(); const events = [];
    const io = { read: async key => values.get(key), write: async (key,value) => { values.set(key, structuredClone(value)); }, notify: collection => events.push(collection) };
    const firstTab = createLocalRegistrationStore(io, { id:()=> 'local-1', code:(()=>{const codes=['111111','222222'];return ()=>codes.shift();})(), now:()=>new Date('2026-12-18T12:00:00Z') });
    const secondTab = createLocalRegistrationStore(io, { now:()=>new Date('2026-12-18T12:01:00Z') });
    const created = await firstTab.save({ plotNumber:'120', phone:'+79990000000', email:'member@example.org', requestedRole:'GARDENER_MEMBER' });
    assert.deepEqual(created, { requestId:'local-1', phoneCode:'111111', emailCode:'222222' });
    const visibleInOtherTab = await secondTab.list();
    assert.equal(visibleInOtherTab[0].localOnly, true);
    assert.equal(visibleInOtherTab[0].deliveryStatus, 'local_demo');
    assert.equal(visibleInOtherTab[0].phoneCode, '111111');
    assert.equal(visibleInOtherTab[0].emailCode, '222222');
    await assert.rejects(() => firstTab.decide('local-1','approve'), /REGISTRATION_CONTACTS_NOT_VERIFIED/);
    assert.equal(await secondTab.verify('local-1','phone','000000'), false);
    assert.equal(await secondTab.verify('local-1','phone','111111'), true);
    assert.equal(await firstTab.verify('local-1','email','222222'), true);
    const verified = await secondTab.list();
    assert.ok(verified[0].phoneVerifiedAt);
    assert.ok(verified[0].emailVerifiedAt);
    assert.equal((await firstTab.decide('local-1','approve')).found, true);
    assert.equal((await secondTab.list())[0].approvalStatus, 'approved');
    assert.ok(events.length >= 4);
    assert.ok(events.every(item => item === 'registration-requests'));
  });
});
