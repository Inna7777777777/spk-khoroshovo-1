import assert from 'node:assert/strict';
import test from 'node:test';
import { realtimeCollectionForMutation } from './realtime-websocket.js';

test('private conversation events are scoped to the conversation id', () => {
  assert.equal(realtimeCollectionForMutation('POST', '/api/private-chats/conv-123/messages'), 'private-chat:conv-123');
  assert.equal(realtimeCollectionForMutation('POST', '/api/private-chats/conv-123/read'), 'private-chat:conv-123');
  assert.equal(realtimeCollectionForMutation('POST', '/api/private-chats'), 'private-chat-list');
});

test('portal mutation routes map to stable client collection keys', () => {
  assert.equal(realtimeCollectionForMutation('POST', '/api/forum/topics'), 'forum');
  assert.equal(realtimeCollectionForMutation('POST', '/api/chat/general/messages'), 'public-chat');
  assert.equal(realtimeCollectionForMutation('PATCH', '/api/documents/123'), 'documents');
  assert.equal(realtimeCollectionForMutation('POST', '/api/payments/receipts'), 'payments');
  assert.equal(realtimeCollectionForMutation('PATCH', '/api/unknown'), 'portal');
});
