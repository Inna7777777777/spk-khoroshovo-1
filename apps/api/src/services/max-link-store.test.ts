import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PrismaClient } from '@spk/db';
import { PrismaMaxConversationLinkStore } from './max-link-store.js';

type Challenge = { id: string; userId: string; payload: string; expiresAt: Date; consumedAt: Date | null };
type Link = { id: string; userId: string; chatId: string; maxUserId: string; consentedAt: Date; revokedAt: Date | null; initiatedByUser: boolean };

function createFakePrisma() {
  const challenges: Challenge[] = [];
  const links: Link[] = [];
  let nextId = 0;
  const delegates = {
    maxBindingChallenge: {
      create: async ({ data }: { data: { userId: string; payload: string; expiresAt: Date } }) => {
        const row: Challenge = { ...data, id: String(++nextId), consumedAt: null };
        challenges.push(row);
        return { id: row.id };
      },
      findFirst: async ({ where }: { where: { payload: string; expiresAt: { gt: Date }; consumedAt: null } }) => {
        const row = challenges.find((item) => item.payload === where.payload && item.expiresAt > where.expiresAt.gt && item.consumedAt === null);
        return row ? { id: row.id, userId: row.userId } : null;
      },
      updateMany: async ({ where, data }: { where: { id: string; expiresAt: { gt: Date }; consumedAt: null }; data: { consumedAt: Date } }) => {
        const row = challenges.find((item) => item.id === where.id && item.expiresAt > where.expiresAt.gt && item.consumedAt === null);
        if (!row) return { count: 0 };
        row.consumedAt = data.consumedAt;
        return { count: 1 };
      },
    },
    maxConversationLink: {
      upsert: async ({ where, create, update }: { where: { userId: string }; create: Omit<Link, 'id'>; update: Omit<Link, 'userId' | 'id'> }) => {
        let row = links.find((item) => item.userId === where.userId);
        if (row) Object.assign(row, update);
        else { row = { ...create, id: String(++nextId) }; links.push(row); }
        return { consentedAt: row.consentedAt };
      },
      findUnique: async ({ where }: { where: { userId: string } }) => {
        const row = links.find((item) => item.userId === where.userId);
        return row ? { chatId: row.chatId, maxUserId: row.maxUserId, consentedAt: row.consentedAt, revokedAt: row.revokedAt, initiatedByUser: row.initiatedByUser } : null;
      },
      findFirst: async ({ where }: { where: { chatId: string; maxUserId: string; revokedAt: null } }) => {
        const row = links.find((item) => item.chatId === where.chatId && item.maxUserId === where.maxUserId && item.revokedAt === null);
        return row ? { id: row.id, userId: row.userId } : null;
      },
      updateMany: async ({ where, data }: { where: { id: string; revokedAt: null }; data: { revokedAt: Date } }) => {
        const row = links.find((item) => item.id === where.id && item.revokedAt === null);
        if (!row) return { count: 0 };
        row.revokedAt = data.revokedAt;
        return { count: 1 };
      },
    },
  };
  const prisma = { ...delegates, $transaction: async <T>(callback: (tx: typeof delegates) => Promise<T>) => callback(delegates) };
  return { prisma: prisma as unknown as PrismaClient, challenges, links };
}

test('creates a random challenge with a ten-minute expiry', async () => {
  const fake = createFakePrisma();
  const challenge = await new PrismaMaxConversationLinkStore(fake.prisma).createBindingChallenge('user-1');
  assert.match(challenge.payload, /^[A-Za-z0-9_-]{40,}$/);
  assert.ok(challenge.expiresAt.getTime() > Date.now() + 9 * 60 * 1000);
  assert.equal(fake.challenges.length, 1);
});

test('consumes a challenge once and stores a voluntary active link', async () => {
  const fake = createFakePrisma();
  const store = new PrismaMaxConversationLinkStore(fake.prisma);
  const challenge = await store.createBindingChallenge('user-2');
  const result = await store.consumeBindingChallenge(challenge.payload, { chatId: 'chat-2', maxUserId: 'max-user-2' });
  assert.ok(result);
  assert.equal(result.userId, 'user-2');
  assert.ok(result.consentedAt instanceof Date);
  assert.equal(await store.consumeBindingChallenge(challenge.payload, { chatId: 'chat-2', maxUserId: 'max-user-2' }), null);
  assert.deepEqual(await store.findActiveVoluntaryLink('user-2'), {
    chatId: 'chat-2', maxUserId: 'max-user-2', consentedAt: result.consentedAt, revokedAt: null, initiatedByUser: true,
  });
});

test('rejects expired challenges without consuming them', async () => {
  const fake = createFakePrisma();
  const store = new PrismaMaxConversationLinkStore(fake.prisma);
  const challenge = await store.createBindingChallenge('user-3');
  fake.challenges[0]!.expiresAt = new Date(Date.now() - 1000);
  assert.equal(await store.consumeBindingChallenge(challenge.payload, { chatId: 'chat-3', maxUserId: 'max-user-3' }), null);
  assert.equal(fake.challenges[0]!.consumedAt, null);
});

test('revokes only the matching active MAX identity', async () => {
  const fake = createFakePrisma();
  const store = new PrismaMaxConversationLinkStore(fake.prisma);
  const challenge = await store.createBindingChallenge('user-4');
  await store.consumeBindingChallenge(challenge.payload, { chatId: 'chat-4', maxUserId: 'max-user-4' });
  const revokedAt = new Date();
  assert.deepEqual(await store.revokeByMaxIdentity({ chatId: 'chat-4', maxUserId: 'max-user-4', revokedAt }), { userId: 'user-4' });
  assert.equal(await store.findActiveVoluntaryLink('user-4'), null);
  assert.equal(await store.revokeByMaxIdentity({ chatId: 'chat-4', maxUserId: 'max-user-4', revokedAt }), null);
});
