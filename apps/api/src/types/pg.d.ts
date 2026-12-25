declare module 'pg' {
  export class Client {
    constructor(config?: {
      connectionString?: string;
      application_name?: string;
      connectionTimeoutMillis?: number;
      keepAlive?: boolean;
      keepAliveInitialDelayMillis?: number;
    });
    connect(): Promise<void>;
    query(text: string, values?: unknown[]): Promise<unknown>;
    end(): Promise<void>;
    on(event: 'notification', listener: (message: { channel?: string; payload?: string }) => void): this;
    on(event: 'error' | 'end', listener: (error?: Error) => void): this;
  }
}
