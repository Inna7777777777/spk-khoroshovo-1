import { useEffect, useState } from 'react';

type Mode = 'online' | 'offline' | 'pending' | 'conflict';
const DB_NAME = 'spk-khoroshovo-data-v1';

async function readQueueState(): Promise<{ pending: number; conflicts: number }> {
  if (typeof indexedDB === 'undefined') return { pending: 0, conflicts: 0 };
  const db = await new Promise<IDBDatabase | null>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME);
    request.onupgradeneeded = () => {
      request.transaction?.abort();
      resolve(null);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve(null);
  });
  if (!db) return { pending: 0, conflicts: 0 };
  try {
    if (!db.objectStoreNames.contains('outbox')) return { pending: 0, conflicts: 0 };
    const records = await new Promise<Array<{ status?: string }>>((resolve, reject) => {
      const request = db.transaction('outbox', 'readonly').objectStore('outbox').getAll();
      request.onsuccess = () => resolve(request.result as Array<{ status?: string }>);
      request.onerror = () => reject(request.error);
    });
    return {
      pending: records.filter(record => ['pending', 'sending', 'failed-retryable'].includes(record.status ?? '')).length,
      conflicts: records.filter(record => record.status === 'conflict').length,
    };
  } finally { db.close(); }
}

export default function OfflineStatusIndicator() {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [queue, setQueue] = useState({ pending: 0, conflicts: 0 });
  useEffect(() => {
    let active = true;
    const refresh = () => {
      setOnline(navigator.onLine);
      void readQueueState().then(value => { if (active) setQueue(value); }).catch(() => undefined);
    };
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    window.addEventListener('spk:sync-state-changed', refresh);
    refresh();
    const interval = window.setInterval(refresh, 12000);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
      window.removeEventListener('spk:sync-state-changed', refresh);
    };
  }, []);
  const mode: Mode = queue.conflicts > 0 ? 'conflict' : !online ? 'offline' : queue.pending > 0 ? 'pending' : 'online';
  const label = mode === 'conflict' ? `Конфликт: ${queue.conflicts}` :
    mode === 'offline' ? 'Офлайн' :
    mode === 'pending' ? `Ожидает синхронизации: ${queue.pending}` : 'Онлайн';
  return <div className={`spk-offline-status is-${mode}`} role="status" aria-live="polite">
    <span className="spk-offline-status-dot" aria-hidden="true" />{label}
  </div>;
}
