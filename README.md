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
| `.where(conditions)` | Equality filters joined with AND, for example `{ status: 'open' }`. |
| `.orderBy(column, dir)` | Sort by a column, `'asc'` (default) or `'desc'`. Without it, rows are newest first. |
| `.limit(n)` | Return at most `n` rows (up to 500; default 200). |
| `.getById(id)` | Resolve to one row. Rejects with status 404 if it does not exist. |
| `.insert(data)` | Insert one row and resolve to it, including `id` and `created_at`. |
| `.where({ id }).update(data)` | Update one row by id and resolve to it. |
| `.where({ id }).delete()` | Delete one row by id. Resolves to `{ ok: true }`. |

Unknown columns in `select`, `where` or `orderBy` reject with status 400.
`update()` and `delete()` work on one row at a time and need `id` in
`where()`.

```ts
const row = await db.from('tasks').getById(42);
await db.from('tasks').where({ id: 42 }).update({ done: true });
await db.from('tasks').where({ id: 42 }).delete();
```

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
  operation: 'INSERT' | 'UPDATE' | 'DELETE';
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
| `onClose(closeCode, reason)` | Called if the connection closes after it was established, other than through `unsubscribe()`. |

## Realtime example

```ts
const subscription = await db.realtime.subscribe(
  'tasks',
  (event) => {
    console.log(event.operation, event.id, event.row);
  },
  {
    onClose: (code, reason) => console.log('closed', code, reason)
  }
);

// Later:
subscription.unsubscribe();
```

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
| `code` | A short reason when known: a Postgres SQLSTATE such as `23505`, or `timeout`, `network_error`, `session_required`, `id_required`, `realtime_closed`, `websocket_unavailable`, `invalid_config`. |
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

- `update()` and `delete()` change one row at a time, by id. Use
  `db.sql.query()` for changes to many rows.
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
- Realtime connections do not reconnect automatically. Use `onClose` to
  subscribe again if you need to.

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
