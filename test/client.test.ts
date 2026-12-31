import { describe, expect, it } from 'vitest';
import { Quartz, QuartzError } from '../src';
import { client, mockFetch } from './helpers';

describe('Quartz constructor', () => {
  it('requires baseUrl, projectId and a credential', () => {
    const fetch = mockFetch().fetch;
    expect(() => new Quartz({ baseUrl: '', projectId: 1, apiKey: 'k', fetch })).toThrow(/baseUrl is required/);
    expect(() => new Quartz({ baseUrl: 'http://x', projectId: 0 as any, apiKey: 'k', fetch })).toThrow(/projectId is required/);
    expect(() => new Quartz({ baseUrl: 'http://x', projectId: 1, fetch })).toThrow(/apiKey or a sessionToken/);
    try {
      new Quartz({ baseUrl: 'http://x', projectId: 1, fetch });
    } catch (err) {
      expect(err).toBeInstanceOf(QuartzError);
      expect((err as QuartzError).code).toBe('invalid_config');
    }
  });
});

describe('authentication headers', () => {
  it('sends an API key as a Bearer token and trims the base URL', async () => {
    const { db, calls } = client([{ body: { project: {}, database: {}, tables: [] } }]);
    await db.project.get();
    expect(calls[0].url.toString()).toBe('http://localhost:3000/api/projects/7');
    expect(calls[0].headers.Authorization).toBe('Bearer sk_live_test');
  });

  it('sends a session token as the session cookie', async () => {
    const { db, calls } = client([{ body: { keys: [] } }], { apiKey: undefined, sessionToken: 'abc' });
    await db.keys.list();
    expect(calls[0].headers.Cookie).toBe('quartz_session=abc');
    expect(calls[0].headers.Authorization).toBeUndefined();
  });

  it('refuses session-only methods with an API key, without sending a request', async () => {
    const { db, calls } = client();
    await expect(db.keys.list()).rejects.toMatchObject({ code: 'session_required', status: 0 });
    await expect(db.keys.create()).rejects.toMatchObject({ code: 'session_required' });
    await expect(db.keys.revoke(1)).rejects.toMatchObject({ code: 'session_required' });
    await expect(db.project.restart()).rejects.toMatchObject({ code: 'session_required' });
    expect(calls).toHaveLength(0);
  });
});

describe('Quartz.login', () => {
  it('returns the session token from the cookie and the user', async () => {
    const { fetch, calls } = mockFetch({
      body: { user: { id: 1, email: 'alex@example.com' } },
      headers: { 'set-cookie': 'quartz_session=tok%2B1; Path=/; HttpOnly' }
    });
    const result = await Quartz.login({ baseUrl: 'http://localhost:3000/', email: 'alex@example.com', password: 'pw', fetch });
    expect(result).toEqual({ sessionToken: 'tok+1', user: { id: 1, email: 'alex@example.com' } });
    expect(calls[0].url.pathname).toBe('/api/auth/login');
    expect(calls[0].body).toEqual({ email: 'alex@example.com', password: 'pw' });
  });

  it('rejects wrong credentials with the server status', async () => {
    const { fetch } = mockFetch({ status: 401, body: { error: 'Invalid email or password' } });
    await expect(Quartz.login({ baseUrl: 'http://x', email: 'a', password: 'b', fetch })).rejects.toMatchObject({
      status: 401,
      message: 'Invalid email or password'
    });
  });

  it('fails clearly when no cookie is readable', async () => {
    const { fetch } = mockFetch({ body: { user: {} } });
    await expect(Quartz.login({ baseUrl: 'http://x', email: 'a', password: 'b', fetch })).rejects.toMatchObject({
      code: 'no_session_cookie'
    });
  });
});

describe('errors', () => {
  it('carries status, code, retryAfter and details from the server', async () => {
    const { db } = client([
      { status: 429, body: { error: 'Daily email limit reached', limit: 50 }, headers: { 'retry-after': '120' } }
    ]);
    const err = await db.email.send({ to: 'alex@example.com', subject: 's', text: 't' }).catch(e => e);
    expect(err).toBeInstanceOf(QuartzError);
    expect(err).toMatchObject({ status: 429, message: 'Daily email limit reached', retryAfter: 120, details: { limit: 50 } });
  });

  it('passes the Postgres SQLSTATE as code', async () => {
    const { db } = client([{ status: 409, body: { error: 'Conflict', code: '23505' } }]);
    await expect(db.from('tasks').insert({ id: 1 })).rejects.toMatchObject({ status: 409, code: '23505' });
  });

  it('uses a generic message when the body has none', async () => {
    const { db } = client([{ status: 502, body: {} }]);
    await expect(db.sql.query('SELECT 1')).rejects.toMatchObject({ message: 'Request failed (502)' });
  });

  it('reports network errors and timeouts with status 0', async () => {
    const failing = (async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;
    const db = new Quartz({ baseUrl: 'http://x', projectId: 1, apiKey: 'k', fetch: failing });
    await expect(db.sql.query('SELECT 1')).rejects.toMatchObject({ status: 0, code: 'network_error' });

    const hanging = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      })) as unknown as typeof fetch;
    const slow = new Quartz({ baseUrl: 'http://x', projectId: 1, apiKey: 'k', fetch: hanging, timeout: 20 });
    await expect(slow.sql.query('SELECT 1')).rejects.toMatchObject({ status: 0, code: 'timeout' });
  });
});
