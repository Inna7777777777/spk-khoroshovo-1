import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createAppeal } from './appeals.js';

describe('appeal personal-data consent', () => {
  it('rejects an appeal without explicit consent before writing personal data', async () => {
    const db: any = { ticket: { create: async () => { throw new Error('MUST_NOT_WRITE'); } } };
    await assert.rejects(
      () => createAppeal(db, { userId: 'admin-1', roles: ['GARDENER_MEMBER'] }, { recipient: 'BOARD', subject: 'Заявление', body: 'Текст', consentAccepted: false }),
      /PDN_CONSENT_REQUIRED/,
    );
  });
});
