/**
 * Additive IndexedDB schema for the Offline-first rollout.
 *
 * The legacy overlays store is intentionally unchanged: its key/value shape and
 * static-mode behavior are part of the existing public contract.
 * New stores use user-scoped compound keys. No private records are written yet.
 */
export const OFFLINE_DB_NAME = 'spk-khoroshovo-data-v1';
export const OFFLINE_DB_VERSION = 2;
export const OVERLAY_STORE = 'overlays';

export const OFFLINE_STORES = {
  readCache: 'readCache',
  outbox: 'outbox',
  syncMeta: 'syncMeta',
} as const;

export type DataMode = 'static' | 'api';
export type CacheVisibility = 'public' | 'private-session';

export type ReadCacheRecord<T = unknown> = {
  userId: string;
  mode: DataMode;
  collection: string;
  cacheKey: string;
  payload: T;
  serverVersion: string | number | null;
  fetchedAt: number;
  expiresAt: number | null;
  visibility: CacheVisibility;
  schemaVersion: number;
};

export type OutboxRecord<T = unknown> = {
  userId: string;
  commandId: string;
  idempotencyKey: string;
  collection: string;
  operation: string;
  entityId: string | null;
  payload: T;
  baseVersion: string | number | null;
  createdAt: number;
  updatedAt: number;
  attemptCount: number;
  nextAttemptAt: number | null;
  status: 'pending' | 'sending' | 'blocked' | 'conflict' | 'failed-retryable' | 'failed-terminal' | 'confirmed';
};

export type SyncMetaRecord<T = unknown> = {
  userId: string;
  key: string;
  value: T;
  updatedAt: number;
};

function requireNonEmpty(value: string, errorCode: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) throw new TypeError(errorCode);
  return value.trim();
}

function requireUserId(userId: string): string {
  return requireNonEmpty(userId, 'OFFLINE_STORAGE_USER_ID_REQUIRED');
}

/** Stable compound keys prevent records from crossing authenticated users. */
export function readCacheKey(userId: string, mode: DataMode, collection: string, cacheKey: string): IDBValidKey {
  return [requireUserId(userId), mode, requireNonEmpty(collection, 'OFFLINE_STORAGE_COLLECTION_REQUIRED'), requireNonEmpty(cacheKey, 'OFFLINE_STORAGE_CACHE_KEY_REQUIRED')];
}

export function outboxKey(userId: string, commandId: string): IDBValidKey {
  return [requireUserId(userId), requireNonEmpty(commandId, 'OFFLINE_STORAGE_COMMAND_ID_REQUIRED')];
}

export function syncMetaKey(userId: string, key: string): IDBValidKey {
  return [requireUserId(userId), requireNonEmpty(key, 'OFFLINE_STORAGE_META_KEY_REQUIRED')];
}

type UpgradeDatabase = Pick<IDBDatabase, 'objectStoreNames' | 'createObjectStore'>;

function ensureStore(
  db: UpgradeDatabase,
  name: string,
  options?: IDBObjectStoreParameters,
): void {
  if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, options);
}

/**
 * Upgrade handler. Never delete, recreate, rename, or alter the legacy
 * overlays store. Version 1 databases are upgraded additively to version 2.
 */
export function upgradeOfflineDatabase(db: UpgradeDatabase, oldVersion: number): void {
  if (oldVersion < 1) ensureStore(db, OVERLAY_STORE);
  if (oldVersion < 2) {
    ensureStore(db, OFFLINE_STORES.readCache, { keyPath: ['userId', 'mode', 'collection', 'cacheKey'] });
    ensureStore(db, OFFLINE_STORES.outbox, { keyPath: ['userId', 'commandId'] });
    ensureStore(db, OFFLINE_STORES.syncMeta, { keyPath: ['userId', 'key'] });
  }
}


export type ReadCacheResult<T> = {
  data: T; stale: boolean; offline: boolean; fetchedAt: number;
  expiresAt: number | null; serverVersion: string | number | null;
};

export function isReadCacheFresh(record: ReadCacheRecord, now = Date.now()): boolean {
  return record.expiresAt === null || record.expiresAt > now;
}

export async function putReadCacheRecord(db: IDBDatabase, record: ReadCacheRecord): Promise<void> {
  if (record.visibility !== 'public' || record.mode !== 'api') throw new TypeError('OFFLINE_READ_CACHE_PUBLIC_API_ONLY');
  readCacheKey(record.userId, record.mode, record.collection, record.cacheKey);
  if (!Number.isFinite(record.fetchedAt) || (record.expiresAt !== null && !Number.isFinite(record.expiresAt))) {
    throw new TypeError('OFFLINE_READ_CACHE_INVALID_TIMESTAMP');
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORES.readCache, 'readwrite');
    tx.objectStore(OFFLINE_STORES.readCache).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('OFFLINE_READ_CACHE_WRITE_FAILED'));
  });
}

export async function getReadCacheRecord<T = unknown>(db: IDBDatabase, userId: string, mode: DataMode, collection: string, cacheKey: string): Promise<ReadCacheRecord<T> | undefined> {
  const key = readCacheKey(userId, mode, collection, cacheKey);
  return new Promise((resolve, reject) => {
    const request = db.transaction(OFFLINE_STORES.readCache, 'readonly').objectStore(OFFLINE_STORES.readCache).get(key);
    request.onsuccess = () => resolve(request.result as ReadCacheRecord<T> | undefined);
    request.onerror = () => reject(request.error ?? new Error('OFFLINE_READ_CACHE_READ_FAILED'));
  });
}

export async function clearReadCacheForUser(db: IDBDatabase, userId: string): Promise<void> {
  const scopedUserId = requireUserId(userId);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORES.readCache, 'readwrite');
    const store = tx.objectStore(OFFLINE_STORES.readCache);
    const request = store.getAll();
    request.onsuccess = () => {
      for (const record of request.result as ReadCacheRecord[]) {
        if (record.userId === scopedUserId) store.delete(readCacheKey(record.userId, record.mode, record.collection, record.cacheKey));
      }
    };
    request.onerror = () => { try { tx.abort(); } catch { /* transaction already ended */ } };
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('OFFLINE_READ_CACHE_CLEAR_FAILED'));
  });
}

export function isNetworkUnavailable(error: unknown): boolean {
  return error instanceof TypeError || (error instanceof Error && error.message === 'NETWORK_UNAVAILABLE');
}

export function resolveReadCacheFallback<T>(record: ReadCacheRecord<T> | undefined, error: unknown, now = Date.now()): ReadCacheResult<T> {
  if (!isNetworkUnavailable(error)) throw error;
  if (!record) throw new Error('NETWORK_UNAVAILABLE');
  return {
    data: record.payload, stale: !isReadCacheFresh(record, now), offline: true,
    fetchedAt: record.fetchedAt, expiresAt: record.expiresAt, serverVersion: record.serverVersion,
  };
}


/**
 * Outbox persistence primitives only. Automatic replay is deliberately not
 * enabled here: a command must not be queued until its API route has an
 * explicit idempotency + optimistic-concurrency contract and an allowlist.
 */
export function validateOutboxRecord(record: OutboxRecord): void {
  requireUserId(record.userId);
  requireNonEmpty(record.commandId, 'OFFLINE_OUTBOX_COMMAND_ID_REQUIRED');
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(record.idempotencyKey)) {
    throw new TypeError('OFFLINE_OUTBOX_IDEMPOTENCY_KEY_INVALID');
  }
  requireNonEmpty(record.collection, 'OFFLINE_OUTBOX_COLLECTION_REQUIRED');
  requireNonEmpty(record.operation, 'OFFLINE_OUTBOX_OPERATION_REQUIRED');
  if (record.entityId !== null && typeof record.entityId !== 'string') {
    throw new TypeError('OFFLINE_OUTBOX_ENTITY_ID_INVALID');
  }
  const isNewGardenDraft = record.collection === 'garden-calendar-drafts' &&
    record.operation === 'create' && record.entityId === null && record.baseVersion === null;
  if (!isNewGardenDraft && (record.baseVersion === null || record.baseVersion === undefined || record.baseVersion === '')) {
    throw new TypeError('OFFLINE_OUTBOX_BASE_VERSION_REQUIRED');
  }
  if (![record.createdAt, record.updatedAt].every(Number.isFinite)
    || !Number.isInteger(record.attemptCount) || record.attemptCount < 0
    || (record.nextAttemptAt !== null && !Number.isFinite(record.nextAttemptAt))) {
    throw new TypeError('OFFLINE_OUTBOX_INVALID_METADATA');
  }
  if (!['pending', 'sending', 'blocked', 'conflict', 'failed-retryable', 'failed-terminal', 'confirmed'].includes(record.status)) {
    throw new TypeError('OFFLINE_OUTBOX_INVALID_STATUS');
  }
}

export async function putOutboxRecord(db: IDBDatabase, record: OutboxRecord): Promise<void> {
  validateOutboxRecord(record);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORES.outbox, 'readwrite');
    tx.objectStore(OFFLINE_STORES.outbox).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('OFFLINE_OUTBOX_WRITE_FAILED'));
  });
}

export async function getOutboxRecord<T = unknown>(db: IDBDatabase, userId: string, commandId: string): Promise<OutboxRecord<T> | undefined> {
  const key = outboxKey(userId, commandId);
  return new Promise((resolve, reject) => {
    const request = db.transaction(OFFLINE_STORES.outbox, 'readonly').objectStore(OFFLINE_STORES.outbox).get(key);
    request.onsuccess = () => resolve(request.result as OutboxRecord<T> | undefined);
    request.onerror = () => reject(request.error ?? new Error('OFFLINE_OUTBOX_READ_FAILED'));
  });
}

export async function listOutboxRecords<T = unknown>(db: IDBDatabase, userId: string): Promise<OutboxRecord<T>[]> {
  const scopedUserId = requireUserId(userId);
  return new Promise((resolve, reject) => {
    const request = db.transaction(OFFLINE_STORES.outbox, 'readonly').objectStore(OFFLINE_STORES.outbox).getAll();
    request.onsuccess = () => resolve((request.result as OutboxRecord<T>[])
      .filter(record => record.userId === scopedUserId)
      .sort((a, b) => a.createdAt - b.createdAt || a.commandId.localeCompare(b.commandId)));
    request.onerror = () => reject(request.error ?? new Error('OFFLINE_OUTBOX_LIST_FAILED'));
  });
}

export async function deleteOutboxRecord(db: IDBDatabase, userId: string, commandId: string): Promise<void> {
  const key = outboxKey(userId, commandId);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORES.outbox, 'readwrite');
    tx.objectStore(OFFLINE_STORES.outbox).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('OFFLINE_OUTBOX_DELETE_FAILED'));
  });
}

export async function clearOutboxForUser(db: IDBDatabase, userId: string): Promise<void> {
  const scopedUserId = requireUserId(userId);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORES.outbox, 'readwrite');
    const store = tx.objectStore(OFFLINE_STORES.outbox);
    const request = store.getAll();
    request.onsuccess = () => {
      for (const record of request.result as OutboxRecord[]) {
        if (record.userId === scopedUserId) store.delete(outboxKey(record.userId, record.commandId));
      }
    };
    request.onerror = () => { try { tx.abort(); } catch { /* transaction already ended */ } };
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('OFFLINE_OUTBOX_CLEAR_FAILED'));
  });
}
