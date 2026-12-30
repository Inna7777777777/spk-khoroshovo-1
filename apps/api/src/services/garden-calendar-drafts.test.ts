import test from 'node:test';
import assert from 'node:assert/strict';
import { createGardenCalendarDraft, listGardenCalendarDrafts, updateGardenCalendarDraft } from './garden-calendar-drafts.js';

function fixture() {
  const rows = new Map<string, any>();
  let next = 0;
  const tx = {
    gardenCalendarDraft: {
      create: async ({ data }: any) => {
        const row = { id: `draft-${++next}`, ...data, version: 1, createdAt: new Date(), updatedAt: new Date() };
        rows.set(row.id, row); return row;
      },
      findMany: async ({ where }: any) => [...rows.values()].filter(row => row.userId === where.userId),
      findFirst: async ({ where }: any) => [...rows.values()].find(row => row.id === where.id && row.userId === where.userId) ?? null,
      updateMany: async ({ where, data }: any) => {
        const row = rows.get(where.id);
        if (!row || row.userId !== where.userId || row.version !== where.version) return { count: 0 };
        const previousVersion = row.version;
        Object.assign(row, data, { version: previousVersion + data.version.increment });
        return { count: 1 };
      },
    },
  };
  const db = { ...tx, $transaction: async (callback: (value: any) => unknown) => callback(tx) } as any;
  return { db, rows };
}

test('garden drafts are private to their owner', async () => {
  const { db } = fixture();
  const created = await createGardenCalendarDraft(db, { userId: 'user-a', roles: [] }, {
    title: 'Полить яблони', date: new Date('2027-05-01'), description: null,
  });
  assert.equal(created.status, 201);
  assert.equal((await listGardenCalendarDrafts(db, { userId: 'user-a', roles: [] })).length, 1);
  assert.equal((await listGardenCalendarDrafts(db, { userId: 'user-b', roles: [] })).length, 0);
  const id = (created.body as any).id;
  const foreign = await updateGardenCalendarDraft(db, { userId: 'user-b', roles: [] }, id, { baseVersion: 1, title: 'Чужая запись' });
  assert.equal(foreign.status, 404);
});

test('If-Match baseVersion update is atomic and increments version', async () => {
  const { db } = fixture();
  const created = await createGardenCalendarDraft(db, { userId: 'user-a', roles: [] }, {
    title: 'Посев', date: new Date('2027-04-01'),
  });
  const id = (created.body as any).id;
  const updated = await updateGardenCalendarDraft(db, { userId: 'user-a', roles: [] }, id, { baseVersion: 1, title: 'Посев томатов' });
  assert.equal(updated.status, 200);
  assert.equal((updated.body as any).version, 2);
  const stale = await updateGardenCalendarDraft(db, { userId: 'user-a', roles: [] }, id, { baseVersion: 1, title: 'Старая версия' });
  assert.equal(stale.status, 409);
  assert.equal((stale.body as any).current.version, 2);
  assert.equal((stale.body as any).current.title, 'Посев томатов');
});
