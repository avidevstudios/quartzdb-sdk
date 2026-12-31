import { QuartzError } from './errors';
import { Context, SESSION_COOKIE, projectPath, request } from './http';
import type { Row } from './types';

export type RealtimeOperation = 'INSERT' | 'UPDATE' | 'DELETE';

export interface RealtimeEvent<T extends Row = Row> {
  table: string;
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

export interface SubscribeOptions {
  /** Fetch rows the server left out because of their size. Default true. */
  fetchOmittedRows?: boolean;
  /** Called when fetching an omitted row fails. The event is still delivered, without a row. */
  onError?: (error: QuartzError) => void;
  /** Called once when the connection closes after it was established. */
  onClose?: (closeCode: number, reason: string) => void;
}

export interface Subscription {
  unsubscribe(): void;
  readonly closed: boolean;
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
   * `closeCode`) if it refuses, for example 4004 for an unknown table.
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

    let ws: any;
    try {
      ws = !this.ctx.apiKey && this.ctx.sessionToken && !(globalThis as any).document
        ? new WS(url.toString(), { headers: { Cookie: `${SESSION_COOKIE}=${this.ctx.sessionToken}` } })
        : new WS(url.toString());
    } catch (err: any) {
      return Promise.reject(new QuartzError(`Could not open realtime connection: ${err?.message || err}`, 0, 'network_error'));
    }

    const fetchOmitted = options.fetchOmittedRows !== false;
    let connected = false;
    let closed = false;
    // Events are delivered in order, even when one waits for a row fetch.
    let queue: Promise<void> = Promise.resolve();

    const subscription: Subscription = {
      unsubscribe: () => {
        if (closed) return;
        closed = true;
        ws.close(1000, 'Unsubscribed');
      },
      get closed() {
        return closed;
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

    return new Promise<Subscription>((resolve, reject) => {
      ws.addEventListener('open', () => {
        if (this.ctx.apiKey) ws.send(JSON.stringify({ type: 'auth', apiKey: this.ctx.apiKey }));
      });

      ws.addEventListener('message', (ev: any) => {
        let msg: any;
        try {
          msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
        } catch {
          return;
        }
        if (msg.type === 'CONNECTED') {
          connected = true;
          resolve(subscription);
          return;
        }
        if (!connected || !['INSERT', 'UPDATE', 'DELETE'].includes(msg.type)) return;
        queue = queue.then(() => deliver(msg));
      });

      ws.addEventListener('close', (ev: any) => {
        const code = typeof ev.code === 'number' ? ev.code : 1006;
        const reason = ev.reason ? String(ev.reason) : '';
        const wasClosed = closed;
        closed = true;
        if (!connected) {
          reject(new QuartzError(closeMessage(code, reason), 0, 'realtime_closed', { closeCode: code }));
        } else if (!wasClosed || code !== 1000) {
          options.onClose?.(code, reason);
        }
      });

      // Errors are followed by a close event, which settles the promise.
      ws.addEventListener('error', () => {});
    });
  }
}
