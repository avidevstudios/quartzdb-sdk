# @quartzdb/sdk

[![CI](https://github.com/avidevstudios/quartzdb-sdk/actions/workflows/ci.yml/badge.svg)](https://github.com/avidevstudios/quartzdb-sdk/actions/workflows/ci.yml)

The TypeScript SDK for [QuartzDB](https://github.com/avidevstudios/quartz-app),
a self-hosted Postgres backend. Each QuartzDB project has its own Postgres
database, file storage, email sending, plain-English queries and realtime
change events. This package wraps the QuartzDB HTTP and WebSocket APIs with
typed methods.

It works in Node.js 18 or later and in modern browsers.

## Install

```bash
npm install @quartzdb/sdk
```

## Quick start

Create a project and an API key in the QuartzDB dashboard, then:

```ts
import { Quartz } from '@quartzdb/sdk';

const db = new Quartz({
  baseUrl: 'http://localhost:3000',
  projectId: 1,
  apiKey: process.env.QUARTZ_API_KEY
});

const task = await db.from('tasks').insert({ title: 'Write docs', priority: 2 });

const open = await db
  .from('tasks')
  .select('id', 'title')
  .where({ done: false })
  .orderBy('priority', 'desc')
  .limit(10);
```

API keys give full access to one project's data. Keep them on the server
and out of browser code.

## Authentication

There are two ways to authenticate, and a client can use either or both:

| Option | Gives access to |
| --- | --- |
| `apiKey` | Rows, storage, email, AI queries, SQL, project info and status, realtime |
| `sessionToken` | Everything above, plus API key management and restart |

Key management and restart need a logged-in session on purpose, so a
leaked API key cannot create new keys or restart the database. To get a
session token on the server:

```ts
const { sessionToken } = await Quartz.login({
  baseUrl: 'http://localhost:3000',
  email: 'you@example.com',
  password: process.env.QUARTZ_PASSWORD
});

const admin = new Quartz({ baseUrl: 'http://localhost:3000', projectId: 1, sessionToken });
```

In a browser, the dashboard's session cookie is sent automatically, so no
token is needed for same-origin requests.

## API reference

### `new Quartz(config)`

| Option | Type | Description |
| --- | --- | --- |
| `baseUrl` | `string` | Your QuartzDB server, for example `http://localhost:3000`. Required. |
| `projectId` | `number \| string` | The project to work with. Required. |
| `apiKey` | `string` | A project API key (`sk_live_...`). |
| `sessionToken` | `string` | A session token from `Quartz.login()`. |
| `timeout` | `number` | Request timeout in milliseconds. Default `30000`. |
| `fetch` | `typeof fetch` | Custom fetch implementation. Defaults to the global `fetch`. |
| `WebSocket` | WebSocket class | For realtime. Defaults to the global `WebSocket`. |

Either `apiKey` or `sessionToken` is required.

### `Quartz.login({ baseUrl, email, password })`

Logs in and resolves to `{ sessionToken, user }`. For server-side use;
browsers do not expose the session cookie to scripts.

### Rows: `db.from(table)`

`from(table)` starts a query. It runs when awaited and resolves to an
array of rows.

| Method | Description |
| --- | --- |
| `.select(...columns)` | Return only these columns. Default: all columns. |
| `.where(conditions)` | Equality filters joined with AND, for example `{ status: 'open' }`. An array matches any of its values: `{ id: [3, 4] }`. |
| `.orderBy(column, dir)` | Sort by a column, `'asc'` (default) or `'desc'`. Without it, rows are newest first. |
| `.limit(n)` | Return at most `n` rows (up to 500; default 200). |
| `.getById(id)` | Resolve to one row. Rejects with status 404 if it does not exist. |
| `.insert(data)` | Insert one row and resolve to it, including `id` and `created_at`. |
| `.where({ id }).update(data)` | Update one row by id and resolve to it. Rejects with 404 if it does not exist. |
| `.where(filter).update(data)` | Update every row that matches any other filter. Resolves to `{ updated }`. |
| `.where(filter).delete()` | Delete the matching rows. Resolves to `{ ok: true, deleted }`. |

Unknown columns in `select`, `where` or `orderBy` reject with status 400.

```ts
const row = await db.from('tasks').getById(42);
await db.from('tasks').where({ id: 42 }).update({ done: true }); // the row
await db.from('tasks').where({ id: 42 }).delete(); // { ok: true, deleted: 1 }
```

### Bulk update and delete

`update()` and `delete()` accept any filter. A filter that is exactly
`{ id: <one value> }` changes that one row; anything else is a bulk change
that resolves to a count:

```ts
const { updated } = await db.from('tasks').where({ status: 'open', owner: 'alex' }).update({ status: 'archived' });
const { deleted } = await db.from('tasks').where({ id: [12, 13, 14] }).delete();
```

- A filter is required. `db.from('tasks').delete()` rejects with code
  `filter_required` without sending a request, so a whole table cannot be
  wiped by accident. To change every row on purpose, use
  `db.sql.query()`.
- One request changes at most 1000 rows (`BULK_MAX_ROWS` on the server).
  A filter that matches more is refused with status 400 and code
  `too_many_rows`; `err.details` has `matched` and `limit`. Nothing is
  changed in that case.
- Realtime subscribers get one event per changed row.
- In TypeScript, `update()` is typed as the row for `.where({ id })` and as
  `{ updated: number }` for other filters.

### Storage: `db.storage`

| Method | Description |
| --- | --- |
| `upload(bucket, file, filename?)` | Upload a `Blob` or `File` (50 MB at most). Resolves to `{ key, bucket }`. |
| `list(bucket)` | Resolve to `{ key, size, lastModified, url }[]`. |
| `getSignedUrl(bucket, key)` | Resolve to a download URL that expires after one hour. |
| `remove(bucket, key)` | Delete a file. |
| `getPublicUrl(bucket, key)` | Deprecated alias of `getSignedUrl`. |

Files belong to the project. Bucket names are 1 to 63 characters of
lowercase letters, digits, `-` and `_`. The server stores each upload
under a new unique key, which `upload()` returns; use that key to download
or delete the file.

```ts
const { key } = await db.storage.upload('avatars', file, 'me.png');
const url = await db.storage.getSignedUrl('avatars', key);
```

### Email: `db.email`

| Method | Description |
| --- | --- |
| `send({ to, subject, html?, text? })` | Send an email. Resolves to `{ id }`. |

`to` is one address or a list of up to 5. Emails are sent from the
address configured on the server.

```ts
await db.email.send({ to: ['a@example.com', 'b@example.com'], subject: 'Welcome', text: 'Hello' });
```

### Plain-English queries: `db.ai`

| Method | Description |
| --- | --- |
| `query(table, question)` | Resolve to `{ question, engine, sql, params, rows, truncated }`. |

```ts
const result = await db.ai.query('tasks', 'show rows where status is done and priority less than 10');
```

The query always runs as a read-only SELECT on that one table. By default
the server uses a rule-based parser (`engine: 'rule-based'`). If the server
has a model provider configured, it may use it instead (`engine: 'ai'`).
Unknown columns and conditions the server cannot understand reject with
status 400.

### SQL: `db.sql`

| Method | Description |
| --- | --- |
| `query(sql, params?)` | Run one statement. Resolves to `{ rows, rowCount, truncated, registry? }`. |

Pass values as `$1`, `$2`, ... in `params` rather than putting them into
the SQL text. After `CREATE TABLE`, `ALTER TABLE` or `DROP TABLE`, the
result includes `registry`, which lists the tables added, updated or
removed; new tables get row endpoints and realtime events.

```ts
const { rows } = await db.sql.query('SELECT * FROM tasks WHERE priority > $1', [5]);
```

### Project: `db.project`

| Method | Description |
| --- | --- |
| `get()` | Resolve to `{ project, database, tables }`. |
| `status()` | Container state and uptime, database size, row count per table, storage use, emails sent today. |
| `restart()` | Start the project database if it is stopped, or restart it. Needs a `sessionToken`. |

### API keys: `db.keys`

All three methods need a `sessionToken`.

| Method | Description |
| --- | --- |
| `list()` | Resolve to `{ id, key_prefix, created_at }[]`. |
| `create()` | Resolve to `{ apiKey, keyPrefix }`. The full key is only returned here. |
| `revoke(keyId)` | Revoke a key. It stops working at once, and its realtime connections close. |

### Realtime: `db.realtime`

`subscribe(table, onEvent, options?)` resolves to a subscription once the
server accepts it.

Each event has this shape:

```ts
interface RealtimeEvent<T> {
  table: string;
  operation: 'INSERT' | 'UPDATE' | 'DELETE' | 'RESYNC';
  id: number | string | null;
  row?: T;            // the row after the change (before it, for DELETE)
  rowOmitted?: boolean;
}
```

The server leaves out rows larger than 7 KB and sets `rowOmitted: true`.
The SDK then fetches the row by id before calling `onEvent`. Events are
delivered in the order they happened.

Options:

| Option | Description |
| --- | --- |
| `fetchOmittedRows` | Fetch rows the server left out. Default `true`. For DELETE events the row cannot be fetched. |
| `onError(error)` | Called if fetching an omitted row fails. The event is still delivered, without `row`. |
| `onClose(closeCode, reason)` | Called once when the subscription ends for good after it was established: a close code that is not retried, or a drop with `reconnect: false`. Not called after `unsubscribe()`. |
| `onStatus(status)` | Called when the status changes: `connecting`, `live`, `reconnecting` or `closed`. |
| `reconnect` | `true` (default), `false`, or `{ minDelayMs, maxDelayMs }` (default 1000 and 30000). See [Reconnecting](#reconnecting). |

The subscription has `unsubscribe()`, `closed` and `status`.

## Realtime example

```ts
const subscription = await db.realtime.subscribe(
  'tasks',
  (event) => {
    console.log(event.operation, event.id, event.row);
  },
  {
    onStatus: (status) => console.log('realtime', status),
    onClose: (code, reason) => console.log('closed for good', code, reason)
  }
);

// Later:
subscription.unsubscribe();
```

### Reconnecting

If the connection drops after the subscription was established (network
loss, a server restart), the SDK reconnects on its own. It waits 1 s
before the first retry and doubles the wait after each failed attempt, up
to 30 s, varying each wait by up to 25% so that many clients do not
retry at the same moment. Each retry authenticates again and subscribes
again, and the wait goes back to 1 s once a retry succeeds.

The status goes through `connecting`, `live`, `reconnecting` and `closed`.
Read it from `subscription.status`, or follow it with `onStatus`.

Realtime uses Postgres LISTEN/NOTIFY, which has no replay: changes made
while the connection was down are not sent later. So after a successful
reconnect the SDK delivers one event with `operation: 'RESYNC'` (no row,
`id: null`). Refetch whatever you show when you get it:

```ts
await db.realtime.subscribe('tasks', async (event) => {
  if (event.operation === 'RESYNC') {
    tasks = await db.from('tasks').limit(100);
    return;
  }
  applyChange(event);
});
```

It does not reconnect:

- after `unsubscribe()`, also while it is waiting to retry;
- when the server closes with 4001 (not authenticated, or the key was
  revoked), 4003 (not your project), 4004 (unknown table), 4400 (bad
  request) or 4410 (project deleted). The status becomes `closed` and
  `onClose` is called with the code.

Options: `reconnect: false` ends the subscription on the first drop and
calls `onClose`; `reconnect: { minDelayMs, maxDelayMs }` changes the
delays. If the very first connection fails, `subscribe()` rejects instead
of retrying.

On Node.js 22 and later and in browsers, the global `WebSocket` is used.
On Node.js 18 and 20, install `ws` and pass it in:

```ts
import WebSocket from 'ws';

const db = new Quartz({ baseUrl, projectId, apiKey, WebSocket });
```

With an API key, the SDK sends the key as the first message on the
connection. A key only opens its own project.

If the server refuses a subscription, `subscribe()` rejects with a
`QuartzError` that has a `closeCode`:

| Close code | Meaning |
| --- | --- |
| 4001 | Not authenticated, invalid key, or the key was revoked |
| 4003 | Project not found, or the key belongs to another project |
| 4004 | Unknown table |
| 4400 | Missing project or table |
| 4410 | The project was deleted |

## Error handling

Every failed call rejects with a `QuartzError`:

| Property | Description |
| --- | --- |
| `message` | What went wrong. |
| `status` | The HTTP status, or `0` when no response was received. |
| `code` | A short reason when known: a Postgres SQLSTATE such as `23505`, or `timeout`, `network_error`, `session_required`, `filter_required`, `too_many_rows`, `realtime_closed`, `websocket_unavailable`, `invalid_config`. |
| `retryAfter` | Seconds to wait, for 429 responses. |
| `closeCode` | The WebSocket close code, for realtime errors. |
| `details` | Any extra fields the server sent. |

```ts
import { Quartz, QuartzError } from '@quartzdb/sdk';

try {
  await db.from('tasks').insert({ title: 'Duplicate' });
} catch (err) {
  if (err instanceof QuartzError) {
    if (err.status === 409) console.log('Already exists');
    else if (err.status === 429) console.log(`Try again in ${err.retryAfter} s`);
    else console.log(err.status, err.code, err.message);
  }
}
```

## Limits

These limits are set by the QuartzDB server:

- Bulk `update()` and `delete()` change at most 1000 rows per request
  and need a filter.
- Row filters are equality only. Use `db.ai.query()` or `db.sql.query()`
  for other comparisons.
- A row list returns at most 500 rows; SQL results at most 1000 rows. SQL
  statements time out after 5 seconds.
- Uploads are limited to 50 MB, and signed URLs expire after one hour.
- Email: up to 5 recipients per message and 50 messages per project per
  day (UTC).
- Realtime events include the row only when it is under 7 KB. Tables
  without an `id` column send events without an id, and their rows cannot
  be fetched by id.
- Realtime has no replay. After a reconnect you get a `RESYNC` event
  and should refetch.

## Development

```bash
npm install
npm run typecheck
npm run build
npm test
```

`npm run build` writes CommonJS and ES module builds with type
declarations to `dist/`. `npm test` runs the unit tests in `test/` with a
mocked `fetch` and WebSocket, so no server is needed. The QuartzDB server
repository runs the built SDK against a real server in its integration
tests.

## License

MIT. See [LICENSE](LICENSE).
