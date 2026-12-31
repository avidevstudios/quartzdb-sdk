import { beforeEach, describe, expect, it } from 'vitest';
import { QuartzError } from '../src';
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
    FakeSocket.last.emit('close', { code: 4410, reason: 'Project deleted' });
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
