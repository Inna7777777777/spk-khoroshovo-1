import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { searchPrivateChatContacts, createPrivateConversation, listPrivateMessages, togglePrivateMessageReaction } from './private-chat.js';

const actor = { userId: 'user-a', roles: ['GARDENER_MEMBER'] as const };
function mockDb(overrides: Record<string, any> = {}) {
  const calls: any[] = [];
  const db: any = {
    calls,
    user: {
      findMany: async ({ where, select, take }: any) => [{ id: 'user-b', fullName: 'Иван Иванов' }],
      findUnique: async () => ({ id: 'user-b' }),
    },
    privateConversation: {
      findUnique: async () => null,
    },
    privateConversationMember: {
      findMany: async () => [{ userId: 'user-a', lastReadAt: new Date('2026-12-20T10:05:00Z') }, { userId: 'user-b', lastReadAt: new Date('2026-12-20T10:06:00Z') }],
      findUnique: async () => ({ id: 'membership-a', role: 'ADMIN', conversation: { id: 'conversation-a', isGroup: true, title: 'Соседи', createdById: 'user-a' } }),
    },
    privateMessage: {
      findMany: async () => [{
        id: 'message-a', body: 'Привет', createdAt: new Date('2026-12-20T10:00:00Z'), editedAt: null, deletedAt: null,
        senderId: 'user-a', sender: { id: 'user-a', fullName: 'Анна' }, attachments: [], reactions: [
          { id: 'r1', userId: 'user-a', emoji: '👍' }, { id: 'r2', userId: 'user-b', emoji: '👍' },
        ], replyTo: null,
      }],
      findFirst: async () => ({ id: 'message-a' }),
    },
    privateMessageReaction: {
      findUnique: async () => null,
      create: async ({ data }: any) => ({ id: 'reaction-a', ...data }),
      delete: async () => ({}),
    },
    auditLog: { create: async () => ({}) },
    $transaction: async (fn: (tx: any) => unknown) => fn(db),
    ...overrides,
  };
  return db;
}

describe('private chat access and persistence', () => {
  it('requires chat permission before searching the member directory', async () => {
    await assert.rejects(() => searchPrivateChatContacts(mockDb(), { userId: 'x', roles: [] }, 'Иван'), /FORBIDDEN:chat:use/);
  });
  it('does not search contacts for one-character queries', async () => {
    const db = mockDb();
    assert.deepEqual(await searchPrivateChatContacts(db, actor, 'И'), []);
  });
  it('returns only the minimal contact directory fields', async () => {
    const contacts = await searchPrivateChatContacts(mockDb(), actor, 'Иван');
    assert.deepEqual(contacts, [{ id: 'user-b', fullName: 'Иван Иванов' }]);
  });
  it('creates a private group with unique members and assigns creator admin', async () => {
    let created: any;
    const db = mockDb({
      user: { findMany: async () => [{ id: 'user-a' }, { id: 'user-b' }, { id: 'user-c' }] },
      $transaction: async (fn: (tx: any) => unknown) => fn({
        privateConversation: { create: async ({ data }: any) => { created = data; return { id: 'group-a', title: data.title, isGroup: data.isGroup }; } },
        auditLog: { create: async () => ({}) },
      }),
    });
    const result = await createPrivateConversation(db, actor, { userIds: ['user-b', 'user-b', 'user-c'], title: 'Соседи' });
    assert.equal(result.id, 'group-a');
    assert.equal(created.isGroup, true);
    assert.equal(created.members.create.length, 3);
    assert.equal(created.members.create.find((member: any) => member.userId === 'user-a').role, 'ADMIN');
  });
  it('formats messages with grouped reactions and hides private metadata', async () => {
    const messages = await listPrivateMessages(mockDb(), actor, 'conversation-a');
    assert.equal(messages[0]!.mine, true);
    assert.equal(messages[0]!.reactions['👍']!.count, 2);
    assert.equal(messages[0]!.reactions['👍']!.mine, true);
    assert.equal(messages[0]!.readByCount, 1);
    assert.equal(messages[0]!.recipientCount, 1);
    assert.equal(JSON.stringify(messages).includes('phone'), false);
  });
  it('rejects unsupported reactions', async () => {
    await assert.rejects(() => togglePrivateMessageReaction(mockDb(), actor, 'conversation-a', 'message-a', '🚫'), /PRIVATE_CHAT_REACTION_INVALID/);
  });
  it('does not expose a conversation to a non-member', async () => {
    const db = mockDb({ privateConversationMember: { findUnique: async () => null } });
    await assert.rejects(() => listPrivateMessages(db, actor, 'secret-conversation'), /PRIVATE_CHAT_NOT_FOUND/);
  });
});
