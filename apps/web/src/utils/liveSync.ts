export type LiveSyncTimer = ReturnType<typeof setInterval>;
export type LiveSyncOptions = {
  setIntervalFn?: (callback: () => void, delayMs: number) => LiveSyncTimer;
  clearIntervalFn?: (timer: LiveSyncTimer) => void;
  isActive?: () => boolean;
};

/**
 * One polling timer per data collection, shared by all mounted subscribers.
 * A collection uses the shortest requested interval and stops polling when
 * its final subscriber leaves.
 */
export function createLiveSyncHub(options: LiveSyncOptions = {}) {
  const schedule = options.setIntervalFn ?? ((callback, delayMs) => setInterval(callback, delayMs));
  const cancel = options.clearIntervalFn ?? (timer => clearInterval(timer));
  const isActive = options.isActive ?? (() => true);
  let pushConnected = false;
  type Entry = { listeners: Set<() => void>; intervals: Map<() => void, number>; timer?: LiveSyncTimer; intervalMs: number };
  const entries = new Map<string, Entry>();

  function notify(collection: string) {
    const entry = entries.get(collection);
    if (!entry) return;
    for (const listener of [...entry.listeners]) listener();
  }

  function reschedule(collection: string, entry: Entry) {
    const nextInterval = Math.min(...[...entry.intervals.values()].filter(value => value > 0));
    const normalized = Number.isFinite(nextInterval) ? nextInterval : 0;
    if (normalized === entry.intervalMs && entry.timer !== undefined) return;
    if (entry.timer !== undefined) {
      cancel(entry.timer);
      entry.timer = undefined;
    }
    entry.intervalMs = normalized;
    if (normalized > 0 && entry.listeners.size > 0) {
      entry.timer = schedule(() => {
        if (isActive() && !pushConnected) notify(collection);
      }, normalized);
    }
  }

  function subscribe(collection: string, listener: () => void, pollMs = 60_000): () => void {
    let entry = entries.get(collection);
    if (!entry) {
      entry = { listeners: new Set(), intervals: new Map(), intervalMs: 0 };
      entries.set(collection, entry);
    }
    entry.listeners.add(listener);
    entry.intervals.set(listener, Number.isFinite(pollMs) ? Math.max(0, pollMs) : 0);
    reschedule(collection, entry);
    let closed = false;
    return () => {
      if (closed) return;
      closed = true;
      const current = entries.get(collection);
      if (!current) return;
      current.listeners.delete(listener);
      current.intervals.delete(listener);
      if (current.listeners.size === 0) {
        if (current.timer !== undefined) cancel(current.timer);
        entries.delete(collection);
      } else {
        reschedule(collection, current);
      }
    };
  }

  function notifyAll() { for (const collection of entries.keys()) notify(collection); }
  function setPushConnected(connected: boolean) {
    if (pushConnected === connected) return;
    pushConnected = connected;
    if (!connected && isActive()) notifyAll();
  }

  return { subscribe, notify, notifyAll, setPushConnected, subscriberCount: (collection: string) => entries.get(collection)?.listeners.size ?? 0 };
}
