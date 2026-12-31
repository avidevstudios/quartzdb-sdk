import { describe, expect, it } from 'vitest';
import { client } from './helpers';

describe('query builder', () => {
  it('sends select, where, orderBy and limit as one request', async () => {
    const { db, calls } = client([{ body: { rows: [{ id: 1, title: 'a' }] } }]);
    const rows = await db.from('tasks').select('id', 'title').where({ done: false }).where({ owner: 'alex' }).orderBy('priority', 'desc').limit(10);
    expect(rows).toEqual([{ id: 1, title: 'a' }]);
    const { url, method } = calls[0];
    expect(method).toBe('GET');
    expect(url.pathname).toBe('/api/projects/7/tables/tasks/rows');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      select: 'id,title',
      where: JSON.stringify({ done: false, owner: 'alex' }),
      orderBy: 'priority',
      dir: 'desc',
      limit: '10'
    });
  });

  it('sends no query parameters for a plain select', async () => {
    const { db, calls } = client([{ body: { rows: [] } }]);
    await db.from('tasks');
    expect(calls[0].url.search).toBe('');
  });

  it('insert, getById, update and delete', async () => {
    const { db, calls } = client([
      { status: 201, body: { row: { id: 5, title: 'x' } } },
      { body: { row: { id: 5, title: 'x' } } },
      { body: { row: { id: 5, title: 'y' } } },
      { body: { ok: true } }
    ]);
    expect(await db.from('tasks').insert({ title: 'x' })).toEqual({ id: 5, title: 'x' });
    expect(await db.from('tasks').getById(5)).toEqual({ id: 5, title: 'x' });
    expect(await db.from('tasks').where({ id: 5 }).update({ title: 'y' })).toEqual({ id: 5, title: 'y' });
    expect(await db.from('tasks').where({ id: 5 }).delete()).toEqual({ ok: true, deleted: 1 });
    expect(calls.map(c => `${c.method} ${c.url.pathname}`)).toEqual([
      'POST /api/projects/7/tables/tasks/rows',
      'GET /api/projects/7/tables/tasks/rows/5',
      'PATCH /api/projects/7/tables/tasks/rows/5',
      'DELETE /api/projects/7/tables/tasks/rows/5'
    ]);
    expect(calls[0].body).toEqual({ title: 'x' });
    expect(calls[2].body).toEqual({ title: 'y' });
  });

  it('update and delete refuse an empty filter without sending a request', async () => {
    const { db, calls } = client();
    await expect(db.from('tasks').update({ done: false })).rejects.toMatchObject({ code: 'filter_required' });
    await expect(db.from('tasks').delete()).rejects.toMatchObject({ code: 'filter_required' });
    await expect(db.from('tasks').where({}).delete()).rejects.toMatchObject({ code: 'filter_required' });
    expect(calls).toHaveLength(0);
  });

  it('bulk update sends where and values to the rows endpoint and resolves to the count', async () => {
    const { db, calls } = client([{ body: { updated: 3 } }]);
    const result = await db.from('tasks').where({ done: true }).where({ owner: 'alex' }).update({ archived: true });
    expect(result).toEqual({ updated: 3 });
    expect(calls[0].method).toBe('PATCH');
    expect(calls[0].url.pathname).toBe('/api/projects/7/tables/tasks/rows');
    expect(calls[0].body).toEqual({ where: { done: true, owner: 'alex' }, values: { archived: true } });
  });

  it('a filter with id and other columns, or a list of ids, is a bulk change', async () => {
    const { db, calls } = client([{ body: { updated: 0 } }, { body: { deleted: 2 } }]);
    expect(await db.from('tasks').where({ id: 5, done: false }).update({ done: true })).toEqual({ updated: 0 });
    expect(await db.from('tasks').where({ id: [5, 6] }).delete()).toEqual({ ok: true, deleted: 2 });
    expect(calls.map(c => `${c.method} ${c.url.pathname}`)).toEqual([
      'PATCH /api/projects/7/tables/tasks/rows',
      'DELETE /api/projects/7/tables/tasks/rows'
    ]);
    expect(calls[1].body).toEqual({ where: { id: [5, 6] } });
  });

  it('bulk errors such as the row cap reject with the server message', async () => {
    const { db } = client([{ status: 400, body: { error: 'This filter matches 1500 rows', code: 'too_many_rows', matched: 1500, limit: 1000 } }]);
    await expect(db.from('tasks').where({ done: false }).delete()).rejects.toMatchObject({
      status: 400,
      code: 'too_many_rows',
      message: 'This filter matches 1500 rows'
    });
  });

  it('encodes table names and ids', async () => {
    const { db, calls } = client([{ body: { row: {} } }]);
    await db.from('my table').getById('a/b');
    expect(calls[0].url.pathname).toBe('/api/projects/7/tables/my%20table/rows/a%2Fb');
  });
});

describe('storage', () => {
  it('upload sends multipart form data and returns the key', async () => {
    const { db, calls } = client([{ status: 201, body: { file: { key: '1-abc-me.png', bucket: 'avatars' } } }]);
    const out = await db.storage.upload('avatars', new Blob(['png']), 'me.png');
    expect(out).toEqual({ key: '1-abc-me.png', bucket: 'avatars' });
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url.pathname).toBe('/api/projects/7/storage/avatars');
    expect(calls[0].body).toBeInstanceOf(FormData);
    expect((calls[0].body.get('file') as File).name).toBe('me.png');
    expect(calls[0].headers['Content-Type']).toBeUndefined();
  });

  it('list, getSignedUrl and remove', async () => {
    const { db, calls } = client([
      { body: { files: [{ key: 'k', size: 3 }] } },
      { body: { url: 'http://storage/signed' } },
      { body: { ok: true } }
    ]);
    expect(await db.storage.list('avatars')).toEqual([{ key: 'k', size: 3 }]);
    expect(await db.storage.getSignedUrl('avatars', 'a b')).toBe('http://storage/signed');
    expect(await db.storage.remove('avatars', 'k')).toEqual({ ok: true });
    expect(calls[1].url.pathname).toBe('/api/projects/7/storage/avatars/url');
    expect(calls[1].url.searchParams.get('key')).toBe('a b');
    expect(calls[2]).toMatchObject({ method: 'DELETE', body: { key: 'k' } });
  });

  it('getPublicUrl is an alias for getSignedUrl', async () => {
    const { db } = client([{ body: { url: 'http://storage/signed' } }]);
    expect(await db.storage.getPublicUrl('a', 'k')).toBe('http://storage/signed');
  });
});

describe('email, ask, sql, project and keys', () => {
  it('email.send posts only the given fields', async () => {
    const { db, calls } = client([{ status: 201, body: { email: { id: 'em_1' } } }]);
    await db.email.send({ to: ['alex@example.com'], subject: 'Hi', html: '<p>Hi</p>' });
    expect(calls[0].url.pathname).toBe('/api/projects/7/email/send');
    expect(calls[0].body).toEqual({ to: ['alex@example.com'], subject: 'Hi', html: '<p>Hi</p>' });
  });

  it('ai.query and sql.query', async () => {
    const answer = { question: 'q', engine: 'rule-based', sql: 'SELECT 1', params: [], rows: [], truncated: false };
    const { db, calls } = client([{ body: answer }, { body: { rows: [{ n: 1 }], rowCount: 1, truncated: false } }]);
    expect(await db.ai.query('tasks', 'q')).toEqual(answer);
    expect(await db.sql.query('SELECT $1::int AS n', [1])).toMatchObject({ rows: [{ n: 1 }] });
    expect(calls[0]).toMatchObject({ method: 'POST', body: { question: 'q' } });
    expect(calls[0].url.pathname).toBe('/api/projects/7/tables/tasks/ask');
    expect(calls[1].body).toEqual({ sql: 'SELECT $1::int AS n', params: [1] });
  });

  it('sql.query sends an empty params list by default', async () => {
    const { db, calls } = client([{ body: { rows: [] } }]);
    await db.sql.query('SELECT 1');
    expect(calls[0].body).toEqual({ sql: 'SELECT 1', params: [] });
  });

  it('project.status, keys and restart with a session', async () => {
    const { db, calls } = client(
      [
        { body: { container: { state: 'running' } } },
        { body: { keys: [{ id: 3 }] } },
        { status: 201, body: { apiKey: 'sk_live_new', keyPrefix: 'sk_live_new...' } },
        { body: { revoked: true, keyId: 3 } },
        { body: { previousState: 'running', status: {} } }
      ],
      { apiKey: undefined, sessionToken: 'tok' }
    );
    expect((await db.project.status()).container.state).toBe('running');
    expect(await db.keys.list()).toEqual([{ id: 3 }]);
    expect(await db.keys.create()).toMatchObject({ apiKey: 'sk_live_new' });
    expect(await db.keys.revoke(3)).toEqual({ revoked: true, keyId: 3 });
    expect((await db.project.restart()).previousState).toBe('running');
    expect(calls.map(c => `${c.method} ${c.url.pathname}`)).toEqual([
      'GET /api/projects/7/status',
      'GET /api/projects/7/api-keys',
      'POST /api/projects/7/api-keys',
      'DELETE /api/projects/7/api-keys/3',
      'POST /api/projects/7/restart'
    ]);
  });
});
