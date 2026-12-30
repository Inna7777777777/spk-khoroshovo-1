import {
  listOutboxRecords, putOutboxRecord, type OutboxRecord,
} from './offlineStorage.js';

export const GARDEN_DRAFT_COLLECTION = 'garden-calendar-drafts';
const MAX_ATTEMPTS = 5;
const BASE_BACKOFF_MS = 1_000;

export type GardenDraftPayload = { title: string; date: string; description?: string | null };
export type GardenDraftConflict<T = unknown> = { local: T; server: unknown; detectedAt: number };
export type OutboxRepository = {
  list(userId: string): Promise<OutboxRecord[]>;
  put(record: OutboxRecord): Promise<void>;
};

export function createGardenDraftOutboxRecord(input: {
  userId: string; commandId: string; idempotencyKey: string; operation: 'create' | 'update';
  entityId?: string | null; payload: GardenDraftPayload; baseVersion: number | null; now?: number;
}): OutboxRecord<GardenDraftPayload> {
  if (!input.userId.trim()) throw new TypeError('OFFLINE_STORAGE_USER_ID_REQUIRED');
  if (!['create', 'update'].includes(input.operation)) throw new TypeError('GARDEN_DRAFT_OPERATION_NOT_ALLOWED');
  if (input.operation === 'update' && (!input.entityId || !Number.isInteger(input.baseVersion) || (input.baseVersion ?? 0) < 1)) {
    throw new TypeError('GARDEN_DRAFT_UPDATE_VERSION_REQUIRED');
  }
  if (input.operation === 'create' && input.baseVersion !== null) throw new TypeError('GARDEN_DRAFT_CREATE_VERSION_MUST_BE_NULL');
  const now = input.now ?? Date.now();
  const record: OutboxRecord<GardenDraftPayload> = {
    userId: input.userId, commandId: input.commandId, idempotencyKey: input.idempotencyKey,
    collection: GARDEN_DRAFT_COLLECTION, operation: input.operation, entityId: input.entityId ?? null,
    payload: input.payload, baseVersion: input.baseVersion, createdAt: now, updatedAt: now,
    attemptCount: 0, nextAttemptAt: null, status: 'pending',
  };
  return record;
}

export function preserveGardenDraftConflict<T>(local: T, server: unknown, now = Date.now()): GardenDraftConflict<T> {
  return { local, server, detectedAt: now };
}

export function isSafeGardenDraftOutboxRecord(record: OutboxRecord): boolean {
  return record.collection === GARDEN_DRAFT_COLLECTION &&
    ((record.operation === 'create' && record.entityId === null && record.baseVersion === null) ||
     (record.operation === 'update' && typeof record.entityId === 'string' &&
       Number.isInteger(record.baseVersion) && Number(record.baseVersion) > 0));
}

export async function enqueueGardenDraftCommand(
  db: IDBDatabase,
  input: Parameters<typeof createGardenDraftOutboxRecord>[0],
): Promise<OutboxRecord<GardenDraftPayload>> {
  const record = createGardenDraftOutboxRecord(input);
  await putOutboxRecord(db, record);
  return record;
}

export function indexedDbOutboxRepository(db: IDBDatabase): OutboxRepository {
  return {
    list: userId => listOutboxRecords(db, userId),
    put: record => putOutboxRecord(db, record),
  };
}

export async function syncGardenDraftOutbox(
  repository: OutboxRepository,
  userId: string,
  send: typeof fetch = fetch,
  now = Date.now(),
): Promise<{ confirmed: number; conflicts: number; retryable: number }> {
  const records = await repository.list(userId);
  let confirmed = 0, conflicts = 0, retryable = 0;
  for (const record of records) {
    if (record.userId !== userId || record.status !== 'pending' && record.status !== 'failed-retryable') continue;
    if (!isSafeGardenDraftOutboxRecord(record) || (record.nextAttemptAt !== null && record.nextAttemptAt > now)) continue;
    const sending: OutboxRecord = { ...record, status: 'sending', updatedAt: now };
    await repository.put(sending);
    const isCreate = record.operation === 'create';
    const path = isCreate ? '/api/garden-calendar/drafts' :
      `/api/garden-calendar/drafts/${encodeURIComponent(record.entityId!)}/update`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json', 'Idempotency-Key': record.idempotencyKey,
    };
    if (!isCreate) headers['If-Match'] = String(record.baseVersion);
    try {
      const response = await send(path, {
        method: 'POST', credentials: 'include', headers, body: JSON.stringify(record.payload),
      });
      const responseBody = await response.json().catch(() => null) as unknown;
      if (response.status === 409 && responseBody && typeof responseBody === 'object' && 'current' in responseBody) {
        await repository.put({
          ...sending, status: 'conflict', updatedAt: now,
          payload: preserveGardenDraftConflict(record.payload, (responseBody as { current: unknown }).current, now),
        });
        conflicts += 1;
      } else if (response.ok) {
        await repository.put({ ...sending, status: 'confirmed', updatedAt: now, payload: responseBody ?? record.payload });
        confirmed += 1;
      } else if (response.status >= 500 && sending.attemptCount + 1 < MAX_ATTEMPTS) {
        const attempts = sending.attemptCount + 1;
        await repository.put({ ...sending, status: 'failed-retryable', attemptCount: attempts,
          nextAttemptAt: now + BASE_BACKOFF_MS * (2 ** (attempts - 1)), updatedAt: now });
        retryable += 1;
      } else {
        await repository.put({ ...sending, status: 'failed-terminal', updatedAt: now });
      }
    } catch {
      if (sending.attemptCount + 1 < MAX_ATTEMPTS) {
        const attempts = sending.attemptCount + 1;
        await repository.put({ ...sending, status: 'failed-retryable', attemptCount: attempts,
          nextAttemptAt: now + BASE_BACKOFF_MS * (2 ** (attempts - 1)), updatedAt: now });
        retryable += 1;
      } else {
        await repository.put({ ...sending, status: 'failed-terminal', updatedAt: now });
      }
    }
  }
  return { confirmed, conflicts, retryable };
}
