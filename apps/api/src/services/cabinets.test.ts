import assert from 'node:assert/strict';
import test from 'node:test';
import { getMemberCabinet, getNonMemberCabinet } from './cabinets.js';
import type { AuthenticatedActor } from './authorization.js';
import type { PrismaClient } from '@spk/db';

test('non-member cabinet returns only the rightsholder plot fields and no other owner data', async () => {
  const calls: Array<{ model: string; args: any }> = [];
  const db = {
    plotTenure: { findMany: async (args: any) => { calls.push({ model: 'plotTenure', args }); return []; } },
    charge: { findMany: async (args: any) => { calls.push({ model: 'charge', args }); return []; } },
  } as unknown as PrismaClient;
  const actor = { userId: 'rightsholder-1', roles: ['USER_NON_MEMBER'] } as AuthenticatedActor;
  await getNonMemberCabinet(db, actor);
  const tenure = calls.find(call => call.model === 'plotTenure')!.args;
  assert.deepEqual(tenure.include.plot.select, { id: true, plotNumber: true, status: true, areaSotka: true });
  const charge = calls.find(call => call.model === 'charge')!.args;
  assert.equal(charge.include, undefined);
  assert.deepEqual(charge.select.plot.select, { id: true, plotNumber: true });
  assert.equal(charge.select.plot.ownerPhone, undefined);
  assert.equal(charge.select.plot.ownerFullName, undefined);
  assert.equal(charge.select.plot.boardNote, undefined);
});

test('member cabinet scopes every personal collection to the authenticated user', async () => {
  const calls: Array<{ model: string; args: any }> = [];
  const db = {
    cooperativeMembership: { findMany: async (args: any) => { calls.push({ model: 'membership', args }); return []; } },
    plotTenure: { findMany: async (args: any) => { calls.push({ model: 'tenure', args }); return []; } },
    charge: { findMany: async (args: any) => { calls.push({ model: 'charge', args }); return []; } },
    meeting: { findMany: async (args: any) => { calls.push({ model: 'meeting', args }); return []; } },
  } as unknown as PrismaClient;
  const actor = { userId: 'authenticated-user-7', roles: ['GARDENER_MEMBER'] } as AuthenticatedActor;
  await getMemberCabinet(db, actor);
  assert.deepEqual(calls.find(call => call.model === 'membership')!.args.where, { userId: 'authenticated-user-7' });
  assert.deepEqual(calls.find(call => call.model === 'tenure')!.args.where, { userId: 'authenticated-user-7', validTo: null });
  assert.deepEqual(calls.find(call => call.model === 'charge')!.args.where, { plot: { tenures: { some: { userId: 'authenticated-user-7', validTo: null } } } });
  assert.deepEqual(calls.find(call => call.model === 'meeting')!.args.where, { snapshots: { some: { userId: 'authenticated-user-7' } } });
});
