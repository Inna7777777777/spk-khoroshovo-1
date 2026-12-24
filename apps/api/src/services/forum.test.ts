import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createForumReply, listForumTopics, toggleForumTopicLike, FORUM_CATEGORIES, normalizeForumCategory } from './forum.js';
const actor = { userId: 'user-1', roles: ['GARDENER_MEMBER'] as const };
function mockDb(overrides: Record<string, any> = {}) {
 const db: any = {
  chatChannel:{findUnique:async()=>({id:'channel-1',allowedRoles:['GARDENER_MEMBER','BOARD']})},
  chatMessage:{findMany:async()=>[],findFirst:async()=>({id:'topic-1'})},
  auditLog:{create:async()=>({})},
  forumReply:{create:async({data}:any)=>({id:'reply-1',...data,createdAt:new Date('2026-12-17T10:00:00Z'),author:{activeRole:'GARDENER_MEMBER'}})},
  forumTopicLike:{findUnique:async()=>null,create:async()=>({}),delete:async()=>({}),count:async()=>1},
  $transaction:async(fn:(tx:any)=>unknown)=>fn(db),...overrides
 };
 return db;
}
describe('forum persistence',()=>{
 it('accepts only known cooperative and gardening categories',()=>{assert.equal(FORUM_CATEGORIES.length,17);assert.equal(normalizeForumCategory('Садоводство: посадки и уход'),'Садоводство: посадки и уход');assert.equal(normalizeForumCategory('unknown'),'Общие вопросы СПК');});
 it('returns replies and aggregate likes without contact details',async()=>{
  const db=mockDb({chatMessage:{findMany:async()=>[{id:'topic-1',authorId:'user-1',body:'Topic',createdAt:new Date('2026-12-16T10:00:00Z'),pinned:true,author:{activeRole:'GARDENER_MEMBER',phone:'+79990000000',email:'private@example.test'},forumReplies:[{id:'r1',topicId:'topic-1',body:'Answer',createdAt:new Date('2026-12-17T10:00:00Z'),author:{activeRole:'BOARD'}}],_count:{forumLikes:3},forumLikes:[{id:'l1'}]}]}});
  const topic=(await listForumTopics(db,actor))[0]!;
  assert.equal(topic.repliesCount,1);assert.equal(topic.canEdit,true);assert.equal(topic.likesCount,3);assert.equal(topic.likedByMe,true);assert.equal(topic.pinned,true);assert.equal(topic.lastActivityAt.toISOString(),'2026-12-17T10:00:00.000Z');
  assert.deepEqual(topic.author,{displayName:'Участник',role:'GARDENER_MEMBER'});
  assert.deepEqual(topic.replies[0]!.author,{displayName:'Участник',role:'BOARD'});
  assert.equal(JSON.stringify(topic).includes('private@example.test'),false);assert.equal(JSON.stringify(topic).includes('+79990000000'),false);
 });
 it('allows anonymous read-only forum listing and never marks an anonymous user as liked',async()=>{
  const db=mockDb({chatMessage:{findMany:async()=>[{id:'topic-public',body:'Public topic',createdAt:new Date(),author:{activeRole:'BOARD'},forumReplies:[],_count:{forumLikes:4},forumLikes:[]}]}});
  const topic=(await listForumTopics(db,undefined))[0]!;
  assert.equal(topic.likesCount,4);assert.equal(topic.likedByMe,false);assert.equal(topic.canEdit,false);
  assert.equal(JSON.stringify(topic).includes('email'),false);
 });
 it('allows editing only to the author or a moderator',async()=>{
  const ownDb=mockDb({chatMessage:{findMany:async()=>[{id:'topic-1',authorId:'another-user',body:'Topic',createdAt:new Date(),author:{activeRole:'GARDENER_MEMBER'},forumReplies:[],_count:{forumLikes:0},forumLikes:[]}]}});
  assert.equal((await listForumTopics(ownDb,actor))[0]!.canEdit,false);
  const moderator={userId:'moderator',roles:['BOARD'] as const};
  assert.equal((await listForumTopics(ownDb,moderator))[0]!.canEdit,true);
 });
 it('validates reply body and length',async()=>{
  await assert.rejects(()=>createForumReply(mockDb(),actor,'topic-1','  '),/FORUM_REPLY_REQUIRED/);
  await assert.rejects(()=>createForumReply(mockDb(),actor,'topic-1','x'.repeat(2001)),/FORUM_REPLY_TOO_LONG/);
 });
 it('persists reply and rejects missing topic',async()=>{
  const reply=await createForumReply(mockDb(),actor,'topic-1','  Hello  ');
  assert.equal(reply.body,'Hello');assert.equal(reply.author.displayName,'Участник');
  await assert.rejects(()=>createForumReply(mockDb({chatMessage:{findFirst:async()=>null}}),actor,'missing','Hello'),/FORUM_TOPIC_NOT_FOUND/);
 });
 it('toggles like on and off',async()=>{
  assert.deepEqual(await toggleForumTopicLike(mockDb(),actor,'topic-1'),{topicId:'topic-1',likesCount:1,likedByMe:true});
  const db=mockDb({forumTopicLike:{findUnique:async()=>({id:'l1'}),create:async()=>({}),delete:async()=>({}),count:async()=>2}});
  assert.deepEqual(await toggleForumTopicLike(db,actor,'topic-1'),{topicId:'topic-1',likesCount:2,likedByMe:false});
 });
 it('requires chat permission',async()=>{await assert.rejects(()=>listForumTopics(mockDb(),{userId:'x',roles:[]}),/FORBIDDEN:chat:use/);});
});
