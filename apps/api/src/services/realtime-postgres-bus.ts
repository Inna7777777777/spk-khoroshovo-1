import { Client } from 'pg';

export const REALTIME_NOTIFY_CHANNEL = 'spk_realtime_events';
const MAX_NOTIFY_BYTES = 7_900;
const MAX_RECIPIENTS_PER_NOTIFY = 40;

export type RealtimeBusEvent =
  | { version: 1; type: 'invalidate'; collection: string; recipients?: string[] }
  | { version: 1; type: 'close-user'; userId: string };

type Logger = { warn?: (fields: Record<string, unknown>, message: string) => void; info?: (fields: Record<string, unknown>, message: string) => void };
type ClientLike = {
  connect(): Promise<void>;
  query(text: string, values?: unknown[]): Promise<unknown>;
  end(): Promise<void>;
  on(event: 'notification', listener: (message: { channel?: string; payload?: string }) => void): ClientLike;
  on(event: 'error' | 'end', listener: (error?: Error) => void): ClientLike;
};
type BusOptions = {
  databaseUrl: string;
  onEvent: (event: RealtimeBusEvent) => void;
  onStateChange?: (connected: boolean) => void;
  logger?: Logger;
  createClient?: (connectionString: string) => ClientLike;
  retryMinMs?: number;
  retryMaxMs?: number;
};

function connectionStringForListener(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  // Prisma-only query options are not PostgreSQL connection parameters.
  for (const key of ['schema', 'connection_limit', 'pool_timeout', 'pgbouncer']) url.searchParams.delete(key);
  return url.toString();
}

function parseEvent(payload: string | undefined): RealtimeBusEvent | null {
  if (!payload || Buffer.byteLength(payload, 'utf8') > MAX_NOTIFY_BYTES) return null;
  try {
    const value = JSON.parse(payload) as Record<string, unknown>;
    if (value.version !== 1) return null;
    if (value.type === 'invalidate' && typeof value.collection === 'string' && value.collection.length > 0 && value.collection.length <= 128) {
      if (value.recipients === undefined) return { version: 1, type: 'invalidate', collection: value.collection };
      if (!Array.isArray(value.recipients) || value.recipients.length > 1000 || value.recipients.some(id => typeof id !== 'string' || id.length === 0 || id.length > 128)) return null;
      return { version: 1, type: 'invalidate', collection: value.collection, recipients: value.recipients as string[] };
    }
    if (value.type === 'close-user' && typeof value.userId === 'string' && value.userId.length > 0 && value.userId.length <= 128) {
      return { version: 1, type: 'close-user', userId: value.userId };
    }
  } catch { /* malformed notifications are ignored */ }
  return null;
}

export class PostgresRealtimeBus {
  private client: ClientLike | null = null;
  private connected = false;
  private stopped = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private retryMs: number;
  private connecting: Promise<boolean> | null = null;
  private lastWarningAt = 0;
  private readonly connectionString: string;
  private readonly createClient: (connectionString: string) => ClientLike;

  constructor(private readonly options: BusOptions) {
    this.connectionString = connectionStringForListener(options.databaseUrl);
    this.createClient = options.createClient ?? ((connectionString) => new Client({
      connectionString,
      application_name: 'spk-api-realtime-listener',
      connectionTimeoutMillis: 5_000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
    }));
    this.retryMs = options.retryMinMs ?? 1_000;
  }

  isConnected() { return this.connected; }

  async start(): Promise<boolean> {
    if (this.stopped) return false;
    if (this.connected) return true;
    if (this.connecting) return this.connecting;
    if (this.reconnectTimer) return false;
    this.connecting = this.connectOnce();
    try { return await this.connecting; }
    finally { this.connecting = null; }
  }

  private async connectOnce(): Promise<boolean> {
    const client = this.createClient(this.connectionString);
    let failed = false;
    const fail = (error?: Error) => {
      if (this.client !== client || this.stopped || failed) return;
      failed = true;
      this.client = null;
      this.setConnected(false);
      if (error) this.warn('PostgreSQL realtime listener disconnected', error);
      void client.end().catch(() => undefined);
      this.scheduleReconnect();
    };
    client.on('notification', message => {
      if (message.channel !== REALTIME_NOTIFY_CHANNEL) return;
      const event = parseEvent(message.payload);
      if (!event) return;
      try { this.options.onEvent(event); }
      catch (error) { this.warn('PostgreSQL realtime event handler failed', error); }
    });
    client.on('error', error => fail(error));
    client.on('end', () => fail(new Error('listener connection ended')));
    try {
      await client.connect();
      if (this.stopped) {
        await client.end().catch(() => undefined);
        return false;
      }
      await client.query(`LISTEN ${REALTIME_NOTIFY_CHANNEL}`);
      if (failed || this.stopped) {
        await client.end().catch(() => undefined);
        return false;
      }
      this.client = client;
      this.retryMs = this.options.retryMinMs ?? 1_000;
      this.setConnected(true);
      return true;
    } catch (error) {
      failed = true;
      await client.end().catch(() => undefined);
      this.setConnected(false);
      this.warn('Unable to connect PostgreSQL realtime listener', error);
      this.scheduleReconnect();
      return false;
    }
  }

  private setConnected(value: boolean) {
    if (this.connected === value) return;
    this.connected = value;
    this.options.onStateChange?.(value);
  }

  private warn(message: string, error: unknown) {
    const now = Date.now();
    if (now - this.lastWarningAt < 30_000) return;
    this.lastWarningAt = now;
    this.options.logger?.warn?.({ err: error instanceof Error ? error.message : String(error) }, message);
  }

  private scheduleReconnect() {
    if (this.stopped || this.reconnectTimer) return;
    const delay = this.retryMs;
    const max = this.options.retryMaxMs ?? 30_000;
    this.retryMs = Math.min(max, Math.max(delay + 1, delay * 2));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.start();
    }, delay);
    this.reconnectTimer.unref?.();
  }

  async publish(event: RealtimeBusEvent): Promise<boolean> {
    if (!this.connected || !this.client) return false;
    try {
      await this.client.query('SELECT pg_notify($1, $2)', [REALTIME_NOTIFY_CHANNEL, JSON.stringify(event)]);
      return true;
    } catch (error) {
      this.warn('Unable to publish PostgreSQL realtime notification', error);
      this.setConnected(false);
      const client = this.client;
      this.client = null;
      if (client) await client.end().catch(() => undefined);
      this.scheduleReconnect();
      return false;
    }
  }

  async publishInvalidation(collection: string, recipients?: Iterable<string>): Promise<boolean> {
    if (!recipients) return this.publish({ version: 1, type: 'invalidate', collection });
    const ids = [...new Set(recipients)].filter(id => typeof id === 'string' && id.length > 0 && id.length <= 128);
    if (ids.length === 0) return this.publish({ version: 1, type: 'invalidate', collection, recipients: [] });
    let ok = true;
    for (let offset = 0; offset < ids.length; offset += MAX_RECIPIENTS_PER_NOTIFY) {
      const sent = await this.publish({
        version: 1,
        type: 'invalidate',
        collection,
        recipients: ids.slice(offset, offset + MAX_RECIPIENTS_PER_NOTIFY),
      });
      ok = sent && ok;
    }
    return ok;
  }

  async closeUser(userId: string): Promise<boolean> {
    return this.publish({ version: 1, type: 'close-user', userId });
  }

  async waitUntilConnected(timeoutMs = 10_000): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (!this.connected && !this.stopped && Date.now() < deadline) {
      await this.start();
      if (!this.connected) await new Promise(resolve => setTimeout(resolve, 100));
    }
    return this.connected;
  }

  async close() {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const client = this.client;
    this.client = null;
    this.setConnected(false);
    if (client) await client.end().catch(() => undefined);
  }
}
