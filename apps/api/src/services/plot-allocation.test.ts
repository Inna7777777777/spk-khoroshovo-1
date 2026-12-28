import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { confirmExistingPlotOwner, transferUnassignedPlot } from './plot-allocation.js';

function mockDb() {
  const state: any = {
    plot: { id: 'plot-16', plotNumber: '283', status: 'UNASSIGNED', ownerUserId: null, ownerPhone: null, ownerFullName: null },
    user: { id: 'user-existing', fullName: 'Иванов Иван Иванович', consentAcceptedAt: new Date('2026-12-18T10:00:00Z') },
    membership: null,
    tenures: [] as any[], histories: [] as any[], audits: [] as any[], transactionCalls: 0,
  };
  const tx: any = {
    plot: {
      findUnique: async () => state.plot,
      update: async ({ data }: any) => { Object.assign(state.plot, data); return state.plot; },
    },
    user: {
      findUnique: async () => state.user,
    },
    cooperativeMembership: {
      findFirst: async () => state.membership,
    },
    plotTenure: {
      findFirst: async () => state.tenures.find((item: any) => !item.validTo) ?? null,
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
const validInput = { fullName: 'Иванов Иван Иванович', phone: '+79990000000', decisionDate: '2026-12-19', protocolRef: 'Протокол № 12', status: 'OCCUPIED_NON_MEMBER' as const };

describe('unassigned plot transfer', () => {
  it('links an existing consenting non-member without changing consent or granting membership', async () => {
    const { db, state } = mockDb();
    const originalConsent = state.user.consentAcceptedAt;
    const result = await transferUnassignedPlot(db, actor, '283', validInput);
    assert.equal(result.status, 'OCCUPIED_NON_MEMBER');
    assert.equal(state.plot.ownerUserId, 'user-existing');
    assert.equal(state.plot.distributionStage, 'TRANSFERRED');
    assert.equal(state.user.consentAcceptedAt, originalConsent);
    assert.equal(state.tenures.length, 1);
    assert.equal(state.tenures[0].docRef, 'Протокол № 12');
    assert.equal(state.histories.length, 1);
    assert.equal(state.histories[0].fromStatus, 'UNASSIGNED');
    assert.equal(state.audits.some((item: any) => item.action === 'PLOT_TRANSFERRED_FROM_UNASSIGNED'), true);
    assert.equal(state.audits.some((item: any) => item.action === 'PDN_CONSENT_GRANTED'), false);
    assert.equal(state.transactionCalls, 1);
  });

  it('requires consent already recorded by the data subject', async () => {
    const { db, state } = mockDb();
    state.user.consentAcceptedAt = null;
    await assert.rejects(() => transferUnassignedPlot(db, actor, '283', validInput), /PDN_CONSENT_REQUIRED/);
    assert.equal(state.plot.ownerUserId, null);
    assert.equal(state.tenures.length, 0);
  });

  it('does not create a user account on behalf of a person', async () => {
    const { db, state } = mockDb();
    state.user = null;
    await assert.rejects(() => transferUnassignedPlot(db, actor, '283', validInput), /PLOT_TRANSFER_USER_MUST_REGISTER/);
    assert.equal(state.tenures.length, 0);
    assert.equal(state.audits.length, 0);
  });

  it('requires separately confirmed active cooperative membership for OCCUPIED_MEMBER', async () => {
    const { db, state } = mockDb();
    await assert.rejects(() => transferUnassignedPlot(db, actor, '283', { ...validInput, status: 'OCCUPIED_MEMBER' }), /MEMBERSHIP_CONFIRMATION_REQUIRED/);
    state.membership = { id: 'membership-1' };
    const result = await transferUnassignedPlot(db, actor, '283', { ...validInput, status: 'OCCUPIED_MEMBER' });
    assert.equal(result.status, 'OCCUPIED_MEMBER');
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
    state.user.fullName = 'Другой Человек';
    await assert.rejects(() => transferUnassignedPlot(db, actor, '283', validInput), /PLOT_TRANSFER_NAME_MISMATCH/);
    assert.equal(state.tenures.length, 0);
  });
});

const validConfirmation = { decisionDate: '2026-12-19', protocolRef: 'Протокол № 13' };

describe('existing rightsholder confirmation', () => {
  it('links a self-registered, consenting rightsholder only with a board protocol', async () => {
    const { db, state } = mockDb();
    state.plot.status = 'OCCUPIED_NON_MEMBER';
    state.plot.ownerPhone = '+79990000000';
    state.plot.ownerFullName = 'Иванов Иван Иванович';
    const originalConsent = state.user.consentAcceptedAt;
    const result = await confirmExistingPlotOwner(db, actor, '283', validConfirmation);
    assert.equal(result.ownerUserId, 'user-existing');
    assert.equal(state.plot.ownerUserId, 'user-existing');
    assert.equal(state.tenures.length, 1);
    assert.equal(state.tenures[0].docRef, 'Протокол № 13');
    assert.equal(state.user.consentAcceptedAt, originalConsent);
    assert.equal(state.audits.some((item: any) => item.action === 'PLOT_EXISTING_OWNER_CONFIRMED'), true);
    assert.equal(state.audits.some((item: any) => item.action === 'PDN_CONSENT_GRANTED'), false);
  });

  it('does not link a legacy owner without recorded consent', async () => {
    const { db, state } = mockDb();
    state.plot.status = 'OCCUPIED_NON_MEMBER';
    state.plot.ownerPhone = '+79990000000';
    state.plot.ownerFullName = 'Иванов Иван Иванович';
    state.user.consentAcceptedAt = null;
    await assert.rejects(() => confirmExistingPlotOwner(db, actor, '283', validConfirmation), /PDN_CONSENT_REQUIRED/);
    assert.equal(state.plot.ownerUserId, null);
    assert.equal(state.tenures.length, 0);
  });

  it('requires separately confirmed membership before linking an occupied member plot', async () => {
    const { db, state } = mockDb();
    state.plot.status = 'OCCUPIED_MEMBER';
    state.plot.ownerPhone = '+79990000000';
    state.plot.ownerFullName = 'Иванов Иван Иванович';
    await assert.rejects(() => confirmExistingPlotOwner(db, actor, '283', validConfirmation), /MEMBERSHIP_CONFIRMATION_REQUIRED/);
    assert.equal(state.plot.ownerUserId, null);
    state.membership = { id: 'membership-1' };
    const result = await confirmExistingPlotOwner(db, actor, '283', validConfirmation);
    assert.equal(result.ownerUserId, 'user-existing');
  });
});
