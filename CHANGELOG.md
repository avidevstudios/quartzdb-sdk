# Changelog

## 0.2.0

This release matches the current QuartzDB server. Storage, email and some
return values changed; see "Breaking changes" before upgrading from 0.1.x.

### Breaking changes

- **Storage**: requests now go to the project-scoped routes
  (`/api/projects/:id/storage/:bucket`). Servers older than this release
  do not have these routes. Bucket names must be 1 to 63 characters of
  lowercase letters, digits, `-` and `_`.
- **Email**: the `from` field was removed from `SendEmailInput`. The server
  always sends from its configured address. `to` accepts one address or a
  list of up to 5.
- `from(table).insert()` and `.update()` now resolve to the row itself
  instead of `{ row }`.
- `ai.query()` results now include `engine`, `params` and `truncated`.
- `delete()` now resolves to `{ ok: true, deleted }` instead of `{ ok: true }`.
- Realtime subscriptions now reconnect after a dropped connection (see
  "Added"). `onClose` is called only when the subscription ends for good;
  pass `reconnect: false` to keep the old behavior of ending on the first
  drop. Events can now have the operation `RESYNC`.
- The error code `id_required` was replaced by `filter_required`.
- Requires Node.js 18 or later (for the global `fetch`).

### Added

- `sessionToken` option and `Quartz.login()` for methods that need a
  logged-in session.
- `keys.list()`, `keys.create()` and `keys.revoke()`.
- `project.get()`, `project.status()` and `project.restart()`.
- `from(table).getById(id)`.
- `from(table).select('col1', 'col2')` now returns only those columns
  (it was accepted but ignored in 0.1.x).
- Bulk changes: `from(table).where({...}).update(values)` and `.delete()`
  work with any filter, not only an id. They resolve to `{ updated }` and
  `{ ok: true, deleted }`. `.where({ id })` alone still updates one row
  and resolves to it. A filter value can be an array, which matches any of
  its values (`{ id: [3, 4] }`). An empty filter is refused with
  `filter_required` before any request is sent. The server changes at
  most 1000 rows per request and refuses larger changes with
  `too_many_rows`, changing nothing.
- `realtime.subscribe(table, onEvent, options)`: events carry `table`,
  `operation`, `id`, and `row` when available. Rows the server leaves out
  because of their size (`rowOmitted: true`) are fetched by id.
- Realtime auto-reconnect: after a dropped connection, `subscribe()` retries
  with exponential backoff from 1 s up to 30 s, with jitter, then
  authenticates and subscribes again. Once it is live again it delivers a
  `RESYNC` event, because changes made while disconnected are not
  replayed. It does not reconnect after `unsubscribe()` or after close
  codes 4001, 4003, 4004, 4400 and 4410. New options `onStatus` and
  `reconnect`, a `status` property on the subscription (`connecting`,
  `live`, `reconnecting`, `closed`), and the `reconnectDelay()` and
  `PERMANENT_CLOSE_CODES` exports.
- `storage.getSignedUrl()`. `getPublicUrl()` remains as a deprecated alias;
  both return a signed URL that expires after one hour.
- `timeout` is now applied to every request.
- `QuartzError` now has `retryAfter`, `closeCode` and `details`, and uses
  codes such as `timeout`, `network_error` and `session_required`.
- `fetch` and `WebSocket` options to supply your own implementations.
- Package `exports` map for ESM and CommonJS.

## 0.1.1

- Added repository and homepage links.

## 0.1.0

- First release.
