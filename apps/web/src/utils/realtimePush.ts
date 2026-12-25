export type RealtimePushClientOptions = {
  endpoint: () => string;
  onEvent: (event: { type: 'invalidate'; collection: string }) => void;
  onConnectionChange: (connected: boolean) => void;
};

export function createRealtimePushClient(options: RealtimePushClientOptions) {
  let socket: WebSocket | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let attempts = 0;
  let stopped = false;

  function clearRetry() {
    if (retryTimer !== undefined) clearTimeout(retryTimer);
    retryTimer = undefined;
  }

  function scheduleReconnect() {
    if (stopped || document.visibilityState !== 'visible' || retryTimer !== undefined) return;
    const delay = Math.min(30_000, 1_000 * (2 ** Math.min(attempts, 5)));
    attempts += 1;
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      connect();
    }, delay);
  }

  function connect() {
    if (stopped || socket || document.visibilityState !== 'visible') return;
    let url: URL;
    try {
      url = new URL(options.endpoint(), window.location.href);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    } catch {
      scheduleReconnect();
      return;
    }
    try {
      const current = new WebSocket(url);
      socket = current;
      current.onopen = () => {
        if (socket !== current) {
          current.close(1000, 'stale connection');
          return;
        }
        attempts = 0;
        options.onConnectionChange(true);
      };
      current.onmessage = event => {
        if (socket !== current || typeof event.data !== 'string' || event.data.length > 4096) return;
        try {
          const value = JSON.parse(event.data) as { type?: unknown; collection?: unknown };
          if (value.type === 'invalidate' && typeof value.collection === 'string') {
            options.onEvent({ type: 'invalidate', collection: value.collection });
          }
        } catch { /* Ignore malformed or unknown realtime events. */ }
      };
      current.onerror = () => current.close();
      current.onclose = () => {
        if (socket !== current) return;
        socket = null;
        options.onConnectionChange(false);
        scheduleReconnect();
      };
    } catch {
      socket = null;
      options.onConnectionChange(false);
      scheduleReconnect();
    }
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'visible') {
      clearRetry();
      options.onEvent({ type: 'invalidate', collection: '*' });
      connect();
    } else {
      clearRetry();
      const current = socket;
      socket = null;
      if (current) current.close(1000, 'tab hidden');
      options.onConnectionChange(false);
    }
  }

  document.addEventListener('visibilitychange', onVisibilityChange);
  connect();

  return () => {
    stopped = true;
    clearRetry();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    const current = socket;
    socket = null;
    if (current && current.readyState < WebSocket.CLOSING) current.close(1000, 'client stopped');
    options.onConnectionChange(false);
  };
}
