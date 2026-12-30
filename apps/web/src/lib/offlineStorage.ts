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
