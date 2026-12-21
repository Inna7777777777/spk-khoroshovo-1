import assert from 'node:assert/strict';
import test from 'node:test';
import { getNonMemberCabinet } from './cabinets.js';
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
