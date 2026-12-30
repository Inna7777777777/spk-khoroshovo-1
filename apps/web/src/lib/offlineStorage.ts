/**
 * Versioned IndexedDB primitives for the DataAdapter.
 *
 * This module is additive: the legacy "overlays" store remains owned by the
 * existing static-mode adapter and is never cleared or re-keyed here.
 * New API-private records are partitioned by the authenticated user_id.
 */
export const DATA_DATABASE_NAME = 'spk-khoroshovo-data-v1';
export const DATA_DATABASE_VERSION = 2;

export const OFFLINE_STORES = {
  overlays: 'overlays',
  readCache: 'readCache',
  outbox: 'outbox',
  syncMeta: 'syncMeta',
} as const;

export type OfflineDataMode = 'static' | 'api';
export type OfflineVisibility = 'public' | 'private-session';
export type OutboxStatus =
  | 'pending'
  | 'sending'
  | 'blocked'
  | 'conflict'
  | 'failed-retryable'
  | 'failed-terminal'
  | 'confirmed';

export type ReadCacheInput<T = unknown> = {
  mode: OfflineDataMode;
  collection: string;
  cacheKey: string;
  payload: T;
  userId?: string | null;
  visibility: OfflineVisibility;
  serverVersion?: string | null;
  fetchedAt: string;
  expiresAt: string | null;
};

export type ReadCacheRecord<T = unknown> = Omit<ReadCacheInput<T>, 'userId'> & {
  userId: string | null;
  scope: string;
  schemaVersion: 1;
};

export type OutboxRecord = {
  commandId: string;
  userId: string;
  collection: string;
  operation: string;
  entityId: string | null;
  payload: unknown;
  baseVersion: string | null;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
  attemptCount: number;
  nextAttemptAt: string | null;
  status: OutboxStatus;
  schemaVersion: 1;
};

export type SyncMetaRecord<T = unknown> = {
  scope: string;
  key: string;
  value: T;
  updatedAt: string;
  schemaVersion: 1;
};

export function userStorageScope(userId?: string | null): string {
  if (userId == null || userId === '') return 'public';
  if (typeof userId !== 'string' || userId.trim() !== userId) {
    throw new Error('INVALID_OFFLINE_USER_ID');
  }
  return `user:${encodeURIComponent(userId)}`;
}

export function createReadCacheRecord<T>(input: ReadCacheInput<T>): ReadCacheRecord<T> {
  if (!input.collection || !input.cacheKey) throw new Error('INVALID_READ_CACHE_KEY');
  const userId = input.userId ?? null;
  if (input.mode === 'static' && (userId !== null || input.visibility !== 'public')) {
    throw new Error('STATIC_CACHE_MUST_BE_PUBLIC');
  }
  if (input.visibility === 'private-session' && (input.mode !== 'api' || !userId)) {
    throw new Error('PRIVATE_CACHE_REQUIRES_API_USER_ID');
  }
  if (input.visibility === 'public' && userId !== null) {
    throw new Error('PUBLIC_CACHE_CANNOT_HAVE_USER_ID');
  }
  return {
    ...input,
    userId,
    scope: userStorageScope(userId),
    serverVersion: input.serverVersion ?? null,
    schemaVersion: 1,
  };
}

export function ensureOfflineStores(db: Pick<IDBDatabase, 'objectStoreNames' | 'createObjectStore'>): void {
  // Never delete, rename, clear, or recreate the legacy overlays store.
  if (!db.objectStoreNames.contains(OFFLINE_STORES.overlays)) {
    db.createObjectStore(OFFLINE_STORES.overlays);
  }
  if (!db.objectStoreNames.contains(OFFLINE_STORES.readCache)) {
    const store = db.createObjectStore(OFFLINE_STORES.readCache, {
      keyPath: ['mode', 'scope', 'collection', 'cacheKey'],
    });
    store.createIndex('by-mode-scope', ['mode', 'scope'], { unique: false });
    store.createIndex('by-user-id', 'userId', { unique: false });
  }
  if (!db.objectStoreNames.contains(OFFLINE_STORES.outbox)) {
    const store = db.createObjectStore(OFFLINE_STORES.outbox, { keyPath: 'commandId' });
    store.createIndex('by-user-id', 'userId', { unique: false });
    store.createIndex('by-status', 'status', { unique: false });
  }
  if (!db.objectStoreNames.contains(OFFLINE_STORES.syncMeta)) {
    db.createObjectStore(OFFLINE_STORES.syncMeta, { keyPath: ['scope', 'key'] });
  }
}

function transactionError(transaction: IDBTransaction): Error {
  return transaction.error ?? new Error('OFFLINE_STORAGE_TRANSACTION_FAILED');
}

export class VersionedOfflineStorage {
  constructor(private readonly getDatabase: () => Promise<IDBDatabase | null>) {}

  async getReadCache<T>(
    mode: OfflineDataMode,
    collection: string,
    cacheKey: string,
    userId?: string | null,
  ): Promise<ReadCacheRecord<T> | undefined> {
    const db = await this.getDatabase();
    if (!db) return undefined;
    const scope = userStorageScope(userId);
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(OFFLINE_STORES.readCache, 'readonly');
      const request = transaction.objectStore(OFFLINE_STORES.readCache)
        .get([mode, scope, collection, cacheKey]);
      let result: ReadCacheRecord<T> | undefined;
      request.onsuccess = () => { result = request.result as ReadCacheRecord<T> | undefined; };
      request.onerror = () => reject(request.error ?? transactionError(transaction));
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = transaction.onabort = () => reject(transactionError(transaction));
    });
  }

  async putReadCache<T>(input: ReadCacheInput<T>): Promise<void> {
    const record = createReadCacheRecord(input);
    const db = await this.getDatabase();
    if (!db) throw new Error('INDEXED_DB_UNAVAILABLE');
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(OFFLINE_STORES.readCache, 'readwrite');
      transaction.objectStore(OFFLINE_STORES.readCache).put(record);
      transaction.oncomplete = () => resolve();
      transaction.onerror = transaction.onabort = () => reject(transactionError(transaction));
    });
  }

  async deleteReadCache(
    mode: OfflineDataMode,
    collection: string,
    cacheKey: string,
    userId?: string | null,
  ): Promise<void> {
    const db = await this.getDatabase();
    if (!db) return;
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(OFFLINE_STORES.readCache, 'readwrite');
      transaction.objectStore(OFFLINE_STORES.readCache)
        .delete([mode, userStorageScope(userId), collection, cacheKey]);
      transaction.oncomplete = () => resolve();
      transaction.onerror = transaction.onabort = () => reject(transactionError(transaction));
    });
  }

  async putOutboxRecord(record: OutboxRecord): Promise<void> {
    if (!record.userId) throw new Error('OUTBOX_REQUIRES_USER_ID');
    const db = await this.getDatabase();
    if (!db) throw new Error('INDEXED_DB_UNAVAILABLE');
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(OFFLINE_STORES.outbox, 'readwrite');
      transaction.objectStore(OFFLINE_STORES.outbox).put({ ...record, schemaVersion: 1 });
      transaction.oncomplete = () => resolve();
      transaction.onerror = transaction.onabort = () => reject(transactionError(transaction));
    });
  }

  async listOutboxForUser(userId: string): Promise<OutboxRecord[]> {
    if (!userId) throw new Error('OUTBOX_REQUIRES_USER_ID');
    const db = await this.getDatabase();
    if (!db) return [];
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(OFFLINE_STORES.outbox, 'readonly');
      const request = transaction.objectStore(OFFLINE_STORES.outbox)
        .index('by-user-id').getAll(userId);
      let result: OutboxRecord[] = [];
      request.onsuccess = () => { result = request.result as OutboxRecord[]; };
      request.onerror = () => reject(request.error ?? transactionError(transaction));
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = transaction.onabort = () => reject(transactionError(transaction));
    });
  }

  async deleteOutboxRecord(commandId: string, userId: string): Promise<void> {
    if (!userId) throw new Error('OUTBOX_REQUIRES_USER_ID');
    const db = await this.getDatabase();
    if (!db) return;
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(OFFLINE_STORES.outbox, 'readwrite');
      const store = transaction.objectStore(OFFLINE_STORES.outbox);
      const request = store.get(commandId);
      request.onsuccess = () => {
        const record = request.result as OutboxRecord | undefined;
        if (record?.userId === userId) store.delete(commandId);
      };
      request.onerror = () => reject(request.error ?? transactionError(transaction));
      transaction.oncomplete = () => resolve();
      transaction.onerror = transaction.onabort = () => reject(transactionError(transaction));
    });
  }

  async getSyncMeta<T>(key: string, userId?: string | null): Promise<SyncMetaRecord<T> | undefined> {
    const db = await this.getDatabase();
    if (!db) return undefined;
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(OFFLINE_STORES.syncMeta, 'readonly');
      const request = transaction.objectStore(OFFLINE_STORES.syncMeta)
        .get([userStorageScope(userId), key]);
      let result: SyncMetaRecord<T> | undefined;
      request.onsuccess = () => { result = request.result as SyncMetaRecord<T> | undefined; };
      request.onerror = () => reject(request.error ?? transactionError(transaction));
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = transaction.onabort = () => reject(transactionError(transaction));
    });
  }

  async putSyncMeta<T>(key: string, value: T, userId?: string | null): Promise<void> {
    const db = await this.getDatabase();
    if (!db) throw new Error('INDEXED_DB_UNAVAILABLE');
    const record: SyncMetaRecord<T> = {
      scope: userStorageScope(userId),
      key,
      value,
      updatedAt: new Date().toISOString(),
      schemaVersion: 1,
    };
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(OFFLINE_STORES.syncMeta, 'readwrite');
      transaction.objectStore(OFFLINE_STORES.syncMeta).put(record);
      transaction.oncomplete = () => resolve();
      transaction.onerror = transaction.onabort = () => reject(transactionError(transaction));
    });
  }
}
