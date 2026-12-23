import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { transferUnassignedPlot } from './plot-allocation.js';

function mockDb() {
  const state: any = {
    plot: { id: 'plot-16', plotNumber: '283', status: 'UNASSIGNED', ownerUserId: null },
    user: null,
    tenures: [] as any[], histories: [] as any[], audits: [] as any[], transactionCalls: 0,
  };
  const tx: any = {
    plot: {
      findUnique: async () => state.plot,
      update: async ({ data }: any) => { Object.assign(state.plot, data); return state.plot; },
    },
    user: {
      findUnique: async () => state.user,
      create: async ({ data }: any) => { state.user = { id: 'user-created', fullName: data.fullName, phone: data.phone, ...data }; return state.user; },
      update: async ({ data }: any) => { Object.assign(state.user, data); return state.user; },
    },
    plotTenure: {
      updateMany: async ({ data }: any) => { for (const item of state.tenures) if (!item.validTo) item.validTo = data.validTo; return { count: state.tenures.length }; },
      create: async ({ data }: any) => { state.tenures.push(data); return data; },
    },
    plotStatusHistory: { create: async ({ data }: any) => { state.histories.push(data); return data; } },
    auditLog: { create: async ({ data }: any) => { state.audits.push(data); return data; } },
  };
  const db: any = { $transaction: async (callback: any) => { state.transactionCalls++; return callback(tx); } };
  return { db, state };
}
const actor = { userId: 'board-member-1', roles: ['BOARD'] as const };
const validInput = { fullName: 'Иванов Иван Иванович', phone: '+79990000000', decisionDate: '2026-12-19', protocolRef: 'Протокол № 12', status: 'OCCUPIED_MEMBER' as const, consentAccepted: true };

describe('unassigned plot transfer', () => {
  it('creates the right-holder and updates Plot, PlotTenure, PlotStatusHistory and audit in one transaction', async () => {
    const { db, state } = mockDb();
    const result = await transferUnassignedPlot(db, actor, '283', validInput);
    assert.equal(result.status, 'OCCUPIED_MEMBER');
    assert.equal(state.plot.ownerUserId, 'user-created');
    assert.equal(state.plot.distributionStage, 'TRANSFERRED');
    assert.equal(state.user.consentPolicyVersion, '2026-12-v1');
    assert.equal(state.user.consentSource, 'plot_transfer');
    assert.equal(state.tenures.length, 1);
    assert.equal(state.tenures[0].docRef, 'Протокол № 12');
    assert.equal(state.histories.length, 1);
    assert.equal(state.histories[0].fromStatus, 'UNASSIGNED');
    assert.equal(state.audits.some((item: any) => item.action === 'PLOT_TRANSFERRED_FROM_UNASSIGNED'), true);
    assert.equal(state.audits.some((item: any) => item.action === 'PDN_CONSENT_GRANTED'), true);
    assert.equal(state.transactionCalls, 1);
  });

  it('rejects transfer without PDN consent before starting a transaction', async () => {
    const { db, state } = mockDb();
    await assert.rejects(() => transferUnassignedPlot(db, actor, '283', { ...validInput, consentAccepted: false }), /PDN_CONSENT_REQUIRED/);
    assert.equal(state.transactionCalls, 0);
  });

  it('does not transfer a plot that is no longer unassigned', async () => {
    const { db, state } = mockDb();
    state.plot.status = 'OCCUPIED_MEMBER';
    await assert.rejects(() => transferUnassignedPlot(db, actor, '283', validInput), /PLOT_NOT_UNASSIGNED/);
    assert.equal(state.tenures.length, 0);
    assert.equal(state.histories.length, 0);
  });

  it('rejects a phone already associated with a different full name', async () => {
    const { db, state } = mockDb();
    state.user = { id: 'existing-user', fullName: 'Другой Человек' };
    await assert.rejects(() => transferUnassignedPlot(db, actor, '283', validInput), /PLOT_TRANSFER_NAME_MISMATCH/);
    assert.equal(state.tenures.length, 0);
  });
});
