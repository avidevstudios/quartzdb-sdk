import { QuartzError } from './errors';
import { Context, SESSION_COOKIE, projectPath, request } from './http';
import type { Row } from './types';

export type RealtimeOperation = 'INSERT' | 'UPDATE' | 'DELETE' | 'RESYNC';

export interface RealtimeEvent<T extends Row = Row> {
  table: string;
  /**
   * INSERT, UPDATE or DELETE for a row change. RESYNC is sent after the
   * subscription reconnected: changes made while it was disconnected are
   * not replayed, so refetch whatever you show. RESYNC events have no row
   * and an id of null.
   */
  operation: RealtimeOperation;
  /** The row's id, or null if the table has no id column. */
  id: number | string | null;
  /**
   * The row after the change (before it, for DELETE). Rows over 7 KB are
   * not sent by the server; the SDK then fetches the row by id, unless
   * `fetchOmittedRows` is false or the row no longer exists.
   */
  row?: T;
  /** True when the server did not include the row in the event. */
  rowOmitted?: boolean;
}

/**
 * connecting: opening the first connection.
 * live: subscribed; events arrive.
 * reconnecting: the connection dropped and the SDK is waiting to retry, or retrying.
 * closed: the subscription has ended and will not reconnect.
 */
export type RealtimeStatus = 'connecting' | 'live' | 'reconnecting' | 'closed';

export interface ReconnectOptions {
  /** Delay before the first retry. Default 1000 ms. */
  minDelayMs?: number;
  /** Longest delay between retries. Default 30000 ms. */
  maxDelayMs?: number;
}

export interface SubscribeOptions {
  /** Fetch rows the server left out because of their size. Default true. */
  fetchOmittedRows?: boolean;
  /** Called when fetching an omitted row fails. The event is still delivered, without a row. */
  onError?: (error: QuartzError) => void;
  /**
   * Called once when the subscription ends for good after it was
   * established: the server refused a reconnect (for example 4001 after the
   * key was revoked), or the connection dropped with reconnect turned off.
   * Not called after unsubscribe().
   */
  onClose?: (closeCode: number, reason: string) => void;
  /** Called whenever the status changes. */
  onStatus?: (status: RealtimeStatus) => void;
  /**
   * Reconnect after a dropped connection, with exponential backoff and
   * jitter between minDelayMs and maxDelayMs. Default true. Pass false to
   * end the subscription on the first drop, as in earlier versions.
   */
  reconnect?: boolean | ReconnectOptions;
}

export interface Subscription {
  unsubscribe(): void;
  readonly closed: boolean;
  readonly status: RealtimeStatus;
}

/**
 * Close codes after which reconnecting cannot help: 4400 bad request,
 * 4001 not authenticated (or the key was revoked), 4003 not your project,
 * 4004 unknown table, 4410 project deleted.
 */
export const PERMANENT_CLOSE_CODES: ReadonlySet<number> = new Set([4400, 4001, 4003, 4004, 4410]);

/**
 * Delay before retry number `attempt` (1 for the first): doubles from
 * minDelayMs up to maxDelayMs, then varies by up to 25% either way, never
 * leaving the [minDelayMs, maxDelayMs] range.
 */
export function reconnectDelay(attempt: number, minDelayMs = 1000, maxDelayMs = 30000, random: () => number = Math.random): number {
  const base = Math.min(maxDelayMs, minDelayMs * 2 ** Math.max(0, attempt - 1));
  const jittered = base * (0.75 + random() * 0.5);
  return Math.round(Math.min(maxDelayMs, Math.max(minDelayMs, jittered)));
}

function closeMessage(code: number, reason: string): string {
  if (reason) return reason;
  if (code === 1006) return 'Realtime connection lost';
  return `Realtime connection closed (${code})`;
}

export class Realtime {
  constructor(private ctx: Context) {}

  /**
   * Subscribes to changes on one table. Resolves once the server has
   * accepted the subscription; rejects with a QuartzError (with
   * `closeCode`) if the first connection fails or is refused, for example
   * 4004 for an unknown table.
   *
   * After that, a dropped connection is retried with backoff (see the
   * reconnect option). Each retry authenticates again and subscribes
   * again; once it is live, a RESYNC event is delivered so the app can
   * refetch, because changes made while disconnected are not replayed.
   *
   * Authentication: with an apiKey, the key is sent as the first message.
   * Without one, browsers send the session cookie automatically; on Node,
   * the sessionToken is sent as a cookie header, which needs a WebSocket
   * implementation that accepts headers, such as the "ws" package.
   */
  subscribe<T extends Row = Row>(
    table: string,
    onEvent: (event: RealtimeEvent<T>) => void,
    options: SubscribeOptions = {}
  ): Promise<Subscription> {
    const WS = this.ctx.WebSocket || (globalThis as any).WebSocket;
    if (!WS) {
      return Promise.reject(new QuartzError(
        'No WebSocket implementation found. Pass the WebSocket class from the "ws" package as the WebSocket option.',
        0,
        'websocket_unavailable'
      ));
    }

    const url = new URL(this.ctx.baseUrl.replace(/^http/, 'ws') + '/ws');
    url.searchParams.set('projectId', String(this.ctx.projectId));
    url.searchParams.set('table', table);

    const fetchOmitted = options.fetchOmittedRows !== false;
    const reconnectOpts: ReconnectOptions | null =
      options.reconnect === false ? null : typeof options.reconnect === 'object' ? options.reconnect : {};

    let ws: any = null;
    let status: RealtimeStatus = 'connecting';
    let everConnected = false;
    let closed = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Events are delivered in order, even when one waits for a row fetch.
    let queue: Promise<void> = Promise.resolve();
    let settle!: { resolve: (s: Subscription) => void; reject: (e: QuartzError) => void };

    const setStatus = (next: RealtimeStatus) => {
      if (status === next) return;
      status = next;
      options.onStatus?.(next);
    };

    const subscription: Subscription = {
      unsubscribe: () => {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        setStatus('closed');
        try {
          ws?.close(1000, 'Unsubscribed');
        } catch {
          // already closing
        }
      },
      get closed() {
        return closed;
      },
      get status() {
        return status;
      }
    };

    const deliver = async (msg: any) => {
      const event: RealtimeEvent<T> = { table: msg.table, operation: msg.type, id: msg.id ?? null };
      if (msg.row) {
        event.row = msg.row;
      } else {
        event.rowOmitted = true;
        if (fetchOmitted && event.operation !== 'DELETE' && event.id !== null) {
          try {
            const body = await request(this.ctx, 'GET', projectPath(this.ctx, `/tables/${encodeURIComponent(table)}/rows/${encodeURIComponent(String(event.id))}`));
            event.row = body.row;
          } catch (err) {
            options.onError?.(err as QuartzError);
          }
        }
      }
      if (!closed) onEvent(event);
    };

    const finish = (code: number, reason: string) => {
      closed = true;
      clearTimeout(timer);
      setStatus('closed');
      options.onClose?.(code, reason);
    };

    const scheduleReconnect = () => {
      attempt += 1;
      setStatus('reconnecting');
      const delay = reconnectDelay(attempt, reconnectOpts?.minDelayMs, reconnectOpts?.maxDelayMs);
      timer = setTimeout(connect, delay);
    };

    const connect = () => {
      if (closed) return;
      let socket: any;
      try {
        socket = !this.ctx.apiKey && this.ctx.sessionToken && !(globalThis as any).document
          ? new WS(url.toString(), { headers: { Cookie: `${SESSION_COOKIE}=${this.ctx.sessionToken}` } })
          : new WS(url.toString());
      } catch (err: any) {
        if (!everConnected) {
          closed = true;
          setStatus('closed');
          settle.reject(new QuartzError(`Could not open realtime connection: ${err?.message || err}`, 0, 'network_error'));
        } else {
          scheduleReconnect();
        }
        return;
      }
      ws = socket;
      let subscribed = false;

      socket.addEventListener('open', () => {
        if (socket === ws && this.ctx.apiKey) socket.send(JSON.stringify({ type: 'auth', apiKey: this.ctx.apiKey }));
      });

      socket.addEventListener('message', (ev: any) => {
        if (socket !== ws || closed) return;
        let msg: any;
        try {
          msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
        } catch {
          return;
        }
        if (msg.type === 'CONNECTED') {
          if (subscribed) return;
          subscribed = true;
          attempt = 0;
          setStatus('live');
          if (!everConnected) {
            everConnected = true;
            settle.resolve(subscription);
          } else {
            queue = queue.then(() => {
              if (!closed) onEvent({ table, operation: 'RESYNC', id: null });
            });
          }
          return;
        }
        if (!subscribed || !['INSERT', 'UPDATE', 'DELETE'].includes(msg.type)) return;
        queue = queue.then(() => deliver(msg));
      });

      socket.addEventListener('close', (ev: any) => {
        if (socket !== ws || closed) return;
        const code = typeof ev.code === 'number' ? ev.code : 1006;
        const reason = ev.reason ? String(ev.reason) : '';
        if (!everConnected) {
          closed = true;
          setStatus('closed');
          settle.reject(new QuartzError(closeMessage(code, reason), 0, 'realtime_closed', { closeCode: code }));
        } else if (!reconnectOpts || PERMANENT_CLOSE_CODES.has(code)) {
          finish(code, reason);
        } else {
          scheduleReconnect();
        }
      });

      // Errors are followed by a close event, which decides what happens next.
      socket.addEventListener('error', () => {});
    };

    return new Promise<Subscription>((resolve, reject) => {
      settle = { resolve, reject };
      options.onStatus?.('connecting');
      connect();
    });
  }
}
