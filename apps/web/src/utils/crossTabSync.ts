export type CrossTabChange = { collection: string; changedAt: number };
export const CROSS_TAB_CHANGE_KEY = 'spk-data-overlay:change-event';
export function createCrossTabChange(collection: string, now = Date.now()): CrossTabChange {
  return { collection, changedAt: now };
}
export function isCrossTabChange(value: unknown, collection: string): value is CrossTabChange {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<CrossTabChange>;
  return item.collection === collection && typeof item.changedAt === 'number' && Number.isFinite(item.changedAt);
}
export function publishCrossTabChange(
  payload: CrossTabChange,
  channel: { postMessage(value: unknown): void } | null,
  storage: { setItem(key: string, value: string): void } | null,
): void {
  try { channel?.postMessage(payload); } catch { /* BroadcastChannel may be unavailable or closed. */ }
  try { storage?.setItem(CROSS_TAB_CHANGE_KEY, JSON.stringify(payload)); } catch { /* Storage may be disabled or full. */ }
}
