import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QuartzError, reconnectDelay } from '../src';
import { FakeSocket, client } from './helpers';

const flush = () => new Promise(r => setTimeout(r, 0));

describe('realtime.subscribe', () => {
  beforeEach(() => {
    FakeSocket.last = undefined as any;
  });

  it('opens /ws for the table and sends the API key as the first message', async () => {
    const { db } = client([], { WebSocket: FakeSocket });
    const pending = db.realtime.subscribe('tasks', () => {});
    const ws = FakeSocket.last;
    expect(ws.url).toBe('ws://localhost:3000/ws?projectId=7&table=tasks');
    ws.emit('open');
    expect(JSON.parse(ws.sent[0])).toEqual({ type: 'auth', apiKey: 'sk_live_test' });
    ws.message({ type: 'CONNECTED', channel: '7:tasks' });
    const sub = await pending;
    expect(sub.closed).toBe(false);
    expect(sub.status).toBe('live');
  });

  it('sends a session token as a cookie header outside the browser', async () => {
    const { db } = client([], { WebSocket: FakeSocket, apiKey: undefined, sessionToken: 'tok' });
    db.realtime.subscribe('tasks', () => {});
    expect(FakeSocket.last.options).toEqual({ headers: { Cookie: 'quartz_session=tok' } });
  });

  it('delivers events in order and maps type to operation', async () => {
    const { db } = client([], { WebSocket: FakeSocket });
    const events: any[] = [];
    const pending = db.realtime.subscribe('tasks', e => events.push(e));
    const ws = FakeSocket.last;
    ws.message({ type: 'INSERT', table: 'tasks', id: 1, row: { id: 1 } });
    ws.message({ type: 'CONNECTED' });
    await pending;
    ws.message({ type: 'INSERT', table: 'tasks', id: 2, row: { id: 2 } });
    ws.message({ type: 'DELETE', table: 'tasks', id: 2, row: { id: 2 } });
    ws.message({ type: 'SOMETHING_ELSE' });
    ws.emit('message', { data: 'not json' });
    await flush();
    expect(events).toEqual([
      { table: 'tasks', operation: 'INSERT', id: 2, row: { id: 2 } },
      { table: 'tasks', operation: 'DELETE', id: 2, row: { id: 2 } }
    ]);
  });

  it('fetches rows the server left out, keeping event order', async () => {
    const { db, calls } = client([{ body: { row: { id: 3, big: 'x' } } }], { WebSocket: FakeSocket });
    const events: any[] = [];
    const pending = db.realtime.subscribe('tasks', e => events.push(e));
    FakeSocket.last.message({ type: 'CONNECTED' });
    await pending;
    FakeSocket.last.message({ type: 'UPDATE', table: 'tasks', id: 3, rowOmitted: true });
    FakeSocket.last.message({ type: 'INSERT', table: 'tasks', id: 4, row: { id: 4 } });
    await flush();
    await flush();
    expect(calls[0].url.pathname).toBe('/api/projects/7/tables/tasks/rows/3');
    expect(events.map(e => [e.id, e.rowOmitted ?? false, e.row])).toEqual([
      [3, true, { id: 3, big: 'x' }],
      [4, false, { id: 4 }]
    ]);
  });

  it('skips the fetch when fetchOmittedRows is false, and reports fetch errors to onError', async () => {
    const { db, calls } = client([{ status: 404, body: { error: 'Not found' } }], { WebSocket: FakeSocket });
    const events: any[] = [];
    const errors: QuartzError[] = [];
    const pending = db.realtime.subscribe('tasks', e => events.push(e), { onError: e => errors.push(e) });
    FakeSocket.last.message({ type: 'CONNECTED' });
    await pending;
    FakeSocket.last.message({ type: 'UPDATE', table: 'tasks', id: 9, rowOmitted: true });
    await flush();
    await flush();
    expect(errors[0]).toMatchObject({ status: 404 });
    expect(events[0]).toEqual({ table: 'tasks', operation: 'UPDATE', id: 9, rowOmitted: true });

    const quiet = client([], { WebSocket: FakeSocket });
    const got: any[] = [];
    const p2 = quiet.db.realtime.subscribe('tasks', e => got.push(e), { fetchOmittedRows: false });
    FakeSocket.last.message({ type: 'CONNECTED' });
    await p2;
    FakeSocket.last.message({ type: 'INSERT', table: 'tasks', id: 1, rowOmitted: true });
    await flush();
    expect(quiet.calls).toHaveLength(0);
    expect(got[0].row).toBeUndefined();
    expect(calls).toHaveLength(1);
  });

  it('rejects with the close code when the server refuses', async () => {
    const { db } = client([], { WebSocket: FakeSocket });
    const pending = db.realtime.subscribe('nope', () => {});
    FakeSocket.last.emit('close', { code: 4004, reason: 'Unknown table "nope"' });
    const err = await pending.catch(e => e);
    expect(err).toBeInstanceOf(QuartzError);
    expect(err).toMatchObject({ closeCode: 4004, code: 'realtime_closed', message: 'Unknown table "nope"' });
  });

  it('calls onClose when the server closes, but not after unsubscribe', async () => {
    const { db } = client([], { WebSocket: FakeSocket });
    const closes: [number, string][] = [];
    const pending = db.realtime.subscribe('tasks', () => {}, { onClose: (c, r) => closes.push([c, r]) });
    FakeSocket.last.message({ type: 'CONNECTED' });
    const sub = await pending;
    const before = FakeSocket.last;
    FakeSocket.last.emit('close', { code: 4410, reason: 'Project deleted' });
    expect(FakeSocket.last).toBe(before);
    expect(closes).toEqual([[4410, 'Project deleted']]);
    expect(sub.closed).toBe(true);

    const second = client([], { WebSocket: FakeSocket });
    const closes2: number[] = [];
    const p2 = second.db.realtime.subscribe('tasks', () => {}, { onClose: c => closes2.push(c) });
    FakeSocket.last.message({ type: 'CONNECTED' });
    const sub2 = await p2;
    sub2.unsubscribe();
    expect(FakeSocket.last.closedWith).toEqual({ code: 1000, reason: 'Unsubscribed' });
    expect(closes2).toEqual([]);
    sub2.unsubscribe();
  });

  it('rejects when no WebSocket implementation is available', async () => {
    const saved = (globalThis as any).WebSocket;
    (globalThis as any).WebSocket = undefined;
    try {
      const { db } = client();
      await expect(db.realtime.subscribe('tasks', () => {})).rejects.toMatchObject({ code: 'websocket_unavailable' });
    } finally {
      (globalThis as any).WebSocket = saved;
    }
  });
});

describe('reconnectDelay', () => {
  it('doubles from 1 s and stops at 30 s', () => {
    const mid = () => 0.5;
    expect([1, 2, 3, 4, 5, 6, 7, 20].map(n => reconnectDelay(n, 1000, 30000, mid))).toEqual([
      1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000
    ]);
  });

  it('adds jitter of up to 25% either way but stays within the bounds', () => {
    expect(reconnectDelay(3, 1000, 30000, () => 0)).toBe(3000);
    expect(reconnectDelay(3, 1000, 30000, () => 1)).toBe(5000);
    expect(reconnectDelay(1, 1000, 30000, () => 0)).toBe(1000);
    expect(reconnectDelay(1, 1000, 30000, () => 1)).toBe(1250);
    expect(reconnectDelay(10, 1000, 30000, () => 0)).toBe(22500);
    expect(reconnectDelay(10, 1000, 30000, () => 1)).toBe(30000);
  });
});

describe('realtime reconnect', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function live(options: Record<string, unknown> = {}) {
    const { db } = client([], { WebSocket: FakeSocket });
    const events: any[] = [];
    const statuses: string[] = [];
    const closes: [number, string][] = [];
    const pending = db.realtime.subscribe('tasks', e => events.push(e), {
      onStatus: s => statuses.push(s),
      onClose: (c, r) => closes.push([c, r]),
      ...options
    });
    const first = FakeSocket.last;
    first.emit('open');
    first.message({ type: 'CONNECTED' });
    const sub = await pending;
    return { sub, events, statuses, closes, first };
  }

  it('reconnects after a drop, authenticates again and sends RESYNC once live', async () => {
    const { sub, events, statuses, first } = await live();
    first.emit('close', { code: 1006 });
    expect(sub.status).toBe('reconnecting');
    expect(sub.closed).toBe(false);

    await vi.advanceTimersByTimeAsync(999);
    expect(FakeSocket.last).toBe(first);
    await vi.advanceTimersByTimeAsync(1);
    const second = FakeSocket.last;
    expect(second).not.toBe(first);
    expect(second.url).toBe(first.url);
    second.emit('open');
    expect(JSON.parse(second.sent[0])).toEqual({ type: 'auth', apiKey: 'sk_live_test' });
    second.message({ type: 'CONNECTED' });
    second.message({ type: 'INSERT', table: 'tasks', id: 8, row: { id: 8 } });
    await vi.advanceTimersByTimeAsync(0);

    expect(events).toEqual([
      { table: 'tasks', operation: 'RESYNC', id: null },
      { table: 'tasks', operation: 'INSERT', id: 8, row: { id: 8 } }
    ]);
    expect(statuses).toEqual(['connecting', 'live', 'reconnecting', 'live']);
    expect(sub.status).toBe('live');
  });

  it('backs off between failed attempts and resets the delay once live again', async () => {
    const { first } = await live();
    first.emit('close', { code: 1006 });
    const times: number[] = [];
    let elapsed = 0;
    for (let i = 0; i < 6; i++) {
      const before = FakeSocket.last;
      while (FakeSocket.last === before) {
        await vi.advanceTimersByTimeAsync(500);
        elapsed += 500;
      }
      times.push(elapsed);
      elapsed = 0;
      if (i < 5) FakeSocket.last.emit('close', { code: 1006 });
    }
    expect(times).toEqual([1000, 2000, 4000, 8000, 16000, 30000]);

    FakeSocket.last.message({ type: 'CONNECTED' });
    const again = FakeSocket.last;
    again.emit('close', { code: 1001, reason: 'Server restarting' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.last).not.toBe(again);
  });

  it.each([
    [4001, 'Invalid API key'],
    [4003, 'This API key belongs to a different project'],
    [4004, 'Unknown table "tasks"'],
    [4410, 'Project deleted']
  ])('does not reconnect after close code %i', async (code, reason) => {
    const { sub, statuses, closes, first } = await live();
    first.emit('close', { code: 1006 });
    await vi.advanceTimersByTimeAsync(1000);
    const retry = FakeSocket.last;
    retry.emit('close', { code, reason });
    await vi.advanceTimersByTimeAsync(60000);
    expect(FakeSocket.last).toBe(retry);
    expect(sub.closed).toBe(true);
    expect(sub.status).toBe('closed');
    expect(statuses).toEqual(['connecting', 'live', 'reconnecting', 'closed']);
    expect(closes).toEqual([[code, reason]]);
  });

  it('does not reconnect after unsubscribe, also while waiting to retry', async () => {
    const { sub, statuses, closes, first } = await live();
    sub.unsubscribe();
    await vi.advanceTimersByTimeAsync(60000);
    expect(FakeSocket.last).toBe(first);
    expect(statuses).toEqual(['connecting', 'live', 'closed']);

    const other = await live();
    other.first.emit('close', { code: 1006 });
    other.sub.unsubscribe();
    await vi.advanceTimersByTimeAsync(60000);
    expect(FakeSocket.last).toBe(other.first);
    expect(other.statuses).toEqual(['connecting', 'live', 'reconnecting', 'closed']);
    expect(closes).toEqual([]);
    expect(other.closes).toEqual([]);
  });

  it('drops events from the old connection and ignores a repeated CONNECTED', async () => {
    const { events, first } = await live();
    first.emit('close', { code: 1006 });
    await vi.advanceTimersByTimeAsync(1000);
    const second = FakeSocket.last;
    first.message({ type: 'INSERT', table: 'tasks', id: 1, row: { id: 1 } });
    second.message({ type: 'CONNECTED' });
    second.message({ type: 'CONNECTED' });
    await vi.advanceTimersByTimeAsync(0);
    expect(events).toEqual([{ table: 'tasks', operation: 'RESYNC', id: null }]);
  });

  it('with reconnect: false, ends on the first drop and reports it to onClose', async () => {
    const { sub, closes, first } = await live({ reconnect: false });
    first.emit('close', { code: 1006 });
    await vi.advanceTimersByTimeAsync(60000);
    expect(FakeSocket.last).toBe(first);
    expect(sub.status).toBe('closed');
    expect(closes).toEqual([[1006, '']]);
  });

  it('uses custom delays', async () => {
    const { first } = await live({ reconnect: { minDelayMs: 200, maxDelayMs: 400 } });
    first.emit('close', { code: 1006 });
    await vi.advanceTimersByTimeAsync(200);
    const second = FakeSocket.last;
    expect(second).not.toBe(first);
    second.emit('close', { code: 1006 });
    await vi.advanceTimersByTimeAsync(399);
    expect(FakeSocket.last).toBe(second);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeSocket.last).not.toBe(second);
  });

  it('still rejects when the first connection fails, without retrying', async () => {
    const { db } = client([], { WebSocket: FakeSocket });
    const statuses: string[] = [];
    const pending = db.realtime.subscribe('tasks', () => {}, { onStatus: s => statuses.push(s) });
    const ws = FakeSocket.last;
    ws.emit('close', { code: 1006 });
    await expect(pending).rejects.toMatchObject({ closeCode: 1006, code: 'realtime_closed' });
    await vi.advanceTimersByTimeAsync(60000);
    expect(FakeSocket.last).toBe(ws);
    expect(statuses).toEqual(['connecting', 'closed']);
  });
});
