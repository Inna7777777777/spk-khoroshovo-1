import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Prisma } from '@spk/db';
import { activateMfaSetup, consumeMfaRecoveryCode, consumeMfaTotpStep } from './mfa.js';

describe('MFA one-time proof consumption', () => {
  it('allows a recovery code to be consumed only once under concurrent requests', async () => {
    let consumed = false;
    const tx = {
      mfaRecoveryCode: {
        updateMany: async ({ where, data }: { where: { userId: string; codeHash: string; consumedAt: null }; data: { consumedAt: Date } }) => {
          assert.equal(where.userId, 'user-1');
          assert.equal(where.consumedAt, null);
          assert.ok(where.codeHash);
          assert.ok(data.consumedAt instanceof Date);
          if (consumed) return { count: 0 };
          consumed = true;
          return { count: 1 };
        },
      },
    } as unknown as Prisma.TransactionClient;

    const outcomes = await Promise.all([
      consumeMfaRecoveryCode(tx, 'user-1', 'ABCD-EFGH-1234'),
      consumeMfaRecoveryCode(tx, 'user-1', 'ABCD-EFGH-1234'),
    ]);
    assert.deepEqual(outcomes.sort(), [false, true]);
  });

  it('uses compare-and-set to prevent a TOTP step from authenticating twice', async () => {
    let storedStep: bigint | null = null;
    const tx = {
      user: {
        updateMany: async ({ where, data }: { where: { id: string; totpLastUsedStep: bigint | null }; data: { totpLastUsedStep: bigint } }) => {
          assert.equal(where.id, 'user-1');
          if (storedStep !== where.totpLastUsedStep) return { count: 0 };
          storedStep = data.totpLastUsedStep;
          return { count: 1 };
        },
      },
    } as unknown as Prisma.TransactionClient;

    const outcomes = await Promise.all([
      consumeMfaTotpStep(tx, 'user-1', null, 123n),
      consumeMfaTotpStep(tx, 'user-1', null, 123n),
    ]);
    assert.deepEqual(outcomes.sort(), [false, true]);
    assert.equal(storedStep, 123n);
  });

  it('activates a pending MFA setup only once for the same encrypted secret', async () => {
    let enabled = false;
    const tx = {
      user: {
        updateMany: async ({ where, data }: { where: { id: string; totpSecret: string; totpEnabled: false; totpLastUsedStep: null }; data: { totpEnabled: true; totpLastUsedStep: bigint } }) => {
          assert.equal(where.id, 'user-1');
          assert.equal(where.totpSecret, 'encrypted-secret');
          if (enabled) return { count: 0 };
          enabled = true;
          assert.equal(data.totpEnabled, true);
          return { count: 1 };
        },
      },
    } as unknown as Prisma.TransactionClient;
    const outcomes = await Promise.all([
      activateMfaSetup(tx, 'user-1', 'encrypted-secret', 321n),
      activateMfaSetup(tx, 'user-1', 'encrypted-secret', 321n),
    ]);
    assert.deepEqual(outcomes.sort(), [false, true]);
  });

  it('does not overwrite a newer TOTP step with an older one', async () => {
    let storedStep: bigint | null = 125n;
    const tx = {
      user: {
        updateMany: async ({ where, data }: { where: { id: string; totpLastUsedStep: bigint | null }; data: { totpLastUsedStep: bigint } }) => {
          if (storedStep !== where.totpLastUsedStep) return { count: 0 };
          storedStep = data.totpLastUsedStep;
          return { count: 1 };
        },
      },
    } as unknown as Prisma.TransactionClient;
    assert.equal(await consumeMfaTotpStep(tx, 'user-1', 124n, 124n), false);
    assert.equal(storedStep, 125n);
  });
});
