# @quartzdb/sdk

Official TypeScript SDK for [Quartz](https://github.com/) — a self-hosted
Postgres backend platform. This talks to a real, running Quartz backend
instance (the Next.js app you deployed) over HTTP — it is not a mock.

## Install

```bash
npm install @quartzdb/sdk
```

## Get an API key first

API keys are project-scoped and are minted from the Quartz dashboard
(**not** via the SDK itself, and never via another API key — that's a
deliberate security boundary). Log into your Quartz dashboard, open a
project, and click **"+ Generate new key"**. Copy it immediately — the
raw key is shown exactly once and cannot be retrieved again afterward.

## Quick Start

```ts
import { Quartz } from '@quartzdb/sdk';

const db = new Quartz({
  apiKey: 'sk_live_...',
  projectId: 'YOUR_PROJECT_ID',
  baseUrl: 'http://localhost:3000', // your Quartz instance's URL
});

const users = await db.from('users').select().where({ active: true }).limit(10);
```

## What's real here (and what isn't yet)

Every method below maps to an actual backend route — nothing here is
decorative. But a few things are more limited than marketing copy might
imply, and it's worth knowing that going in:

| Feature | Status |
|---|---|
| `.select()` / `.where()` / `.orderBy()` / `.limit()` | Real server-side SQL filtering |
| `.insert()` | Real |
| `.update()` / `.delete()` | Real, but **only by id** (`.where({ id })`) — no bulk conditional update/delete endpoint yet |
| `storage.upload/list/remove/getPublicUrl` | Real, via MinIO. `getPublicUrl` returns a **time-limited signed URL**, not a permanently public one |
| `email.send()` | Real, via [Resend](https://resend.com) — requires `RESEND_API_KEY` set on the server |
| `ai.query(table, question)` | Real, but **table-scoped** — it's a deterministic rule-based NL→SQL compiler, not a general LLM that can query your whole schema freely |
| `sql.query(sql, params)` | Real — raw parameterized SQL against your own project database |
| `.select('col1', 'col2')` column projection | **Not implemented yet** — always returns full rows; accepted for API familiarity but currently a no-op |

## API Reference

### `new Quartz(config)`
```ts
{
  apiKey: string;
  projectId: string | number;
  baseUrl: string;
  timeout?: number; // default 30000ms
}
```

### Data API
```ts
await db.from('users').select().where({ active: true }).orderBy('created_at', 'desc').limit(10);
await db.from('users').insert({ name: 'Jane', email: 'jane@example.com' });
await db.from('users').where({ id: 5 }).update({ active: false });
await db.from('users').where({ id: 5 }).delete();
```

### Storage
```ts
const { key } = await db.storage.upload('avatars', file);
const files = await db.storage.list('avatars');
const url = await db.storage.getPublicUrl('avatars', key);
await db.storage.remove('avatars', key);
```

### Email
```ts
await db.email.send({ from: 'hello@myapp.com', to: 'user@email.com', subject: 'Welcome!', html: '<h1>Hi</h1>' });
```

### AI Queries
```ts
const result = await db.ai.query('tasks', 'show rows where priority is greater than 40');
console.log(result.sql, result.rows);
```

### Raw SQL
```ts
const { rows } = await db.sql.query('SELECT * FROM users WHERE id = $1', [5]);
```

### Error handling
```ts
import { QuartzError } from '@quartzdb/sdk';
try {
  await db.from('users').insert({ email: 'test' });
} catch (err) {
  if (err instanceof QuartzError) {
    console.error(err.message, err.status, err.code);
  }
}
```

## Building & publishing this package

```bash
npm install
npm run build
npm login
npm publish --access public
```

## License
MIT
