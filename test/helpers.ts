import { Quartz } from '../src';

export interface Call {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body?: any;
}

type Reply = { status?: number; body?: unknown; headers?: Record<string, string> };

// A fetch stand-in that records each request and answers from a queue.
export function mockFetch(...replies: Reply[]) {
  const calls: Call[] = [];
  const fn = async (input: string, init: RequestInit = {}) => {
    const body = init.body;
    calls.push({
      url: new URL(input),
      method: init.method || 'GET',
      headers: (init.headers || {}) as Record<string, string>,
      body: typeof body === 'string' ? JSON.parse(body) : body
    });
    const reply = replies.length > 1 ? replies.shift()! : replies[0] || {};
    return new Response(JSON.stringify(reply.body ?? {}), {
      status: reply.status ?? 200,
      headers: { 'content-type': 'application/json', ...(reply.headers || {}) }
    });
  };
  return { fetch: fn as unknown as typeof fetch, calls };
}

export function client(replies: Reply[] = [], options: Record<string, unknown> = {}) {
  const mock = mockFetch(...replies);
  const db = new Quartz({ baseUrl: 'http://localhost:3000/', projectId: 7, apiKey: 'sk_live_test', fetch: mock.fetch, ...options });
  return { db, calls: mock.calls };
}

// A WebSocket stand-in driven by the test.
export class FakeSocket {
  static last: FakeSocket;
  url: string;
  options: any;
  sent: string[] = [];
  closedWith?: { code: number; reason: string };
  private listeners: Record<string, ((ev: any) => void)[]> = {};

  constructor(url: string, options?: any) {
    this.url = url;
    this.options = options;
    FakeSocket.last = this;
  }
  addEventListener(type: string, fn: (ev: any) => void) {
    (this.listeners[type] ||= []).push(fn);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close(code = 1000, reason = '') {
    this.closedWith = { code, reason };
    this.emit('close', { code, reason });
  }
  emit(type: string, ev: any = {}) {
    for (const fn of this.listeners[type] || []) fn(ev);
  }
  message(data: unknown) {
    this.emit('message', { data: JSON.stringify(data) });
  }
}
