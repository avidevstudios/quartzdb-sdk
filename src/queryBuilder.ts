import { throwIfError, QuartzError } from './errors';
import type { InsertResult } from './types';

interface HttpContext {
  baseUrl: string;
  apiKey: string;
  projectId: string | number;
  timeout: number;
}

/**
 * A lazy, chainable query builder. Nothing hits the network until you
 * `await` it (or call .then() explicitly) — it implements PromiseLike
 * so `await db.from('users').select().where(...).limit(10)` works
 * without a trailing `.execute()`.
 *
 * Backend reality check (so this class doesn't overpromise):
 *   - select/where/orderBy/limit map to real server-side SQL filtering
 *     (see the rows GET endpoint) — these are NOT client-side filters.
 *   - update/delete currently require the where clause to include `id`,
 *     because the backend only exposes single-row update/delete by id
 *     (no bulk-update endpoint yet). Calling .update()/.delete() without
 *     an id in .where() throws a QuartzError explaining this.
 */
export class QueryBuilder<T = any> implements PromiseLike<T[]> {
  private _where: Record<string, any> = {};
  private _orderBy?: { column: string; dir: 'asc' | 'desc' };
  private _limit?: number;

  constructor(private ctx: HttpContext, private table: string) {}

  select(..._columns: string[]): this {
    // Column selection isn't implemented server-side yet (the backend
    // always returns full rows) — accepted here for API familiarity and
    // forward-compatibility, but currently a no-op. Documented in README.
    return this;
  }

  where(conditions: Record<string, any>): this {
    Object.assign(this._where, conditions);
    return this;
  }

  orderBy(column: string, dir: 'asc' | 'desc' = 'asc'): this {
    this._orderBy = { column, dir };
    return this;
  }

  limit(n: number): this {
    this._limit = n;
    return this;
  }

  private buildUrl(): string {
    const url = new URL(`${this.ctx.baseUrl}/api/projects/${this.ctx.projectId}/tables/${this.table}/rows`);
    if (Object.keys(this._where).length) url.searchParams.set('where', JSON.stringify(this._where));
    if (this._orderBy) {
      url.searchParams.set('orderBy', this._orderBy.column);
      url.searchParams.set('dir', this._orderBy.dir);
    }
    if (this._limit) url.searchParams.set('limit', String(this._limit));
    return url.toString();
  }

  private async execSelect(): Promise<T[]> {
    const res = await fetch(this.buildUrl(), {
      headers: { Authorization: `Bearer ${this.ctx.apiKey}` }
    });
    const body = await throwIfError(res);
    return body.rows;
  }

  then<TResult1 = T[], TResult2 = never>(
    onfulfilled?: ((value: T[]) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): PromiseLike<TResult1 | TResult2> {
    return this.execSelect().then(onfulfilled, onrejected);
  }

  async insert(data: Record<string, any>): Promise<InsertResult<T>> {
    const res = await fetch(`${this.ctx.baseUrl}/api/projects/${this.ctx.projectId}/tables/${this.table}/rows`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.ctx.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    return throwIfError(res);
  }

  async update(data: Record<string, any>): Promise<InsertResult<T>> {
    const id = this._where.id;
    if (id === undefined) {
      throw new QuartzError(
        'update() currently requires .where({ id }) — the backend only supports single-row updates by id, not bulk conditional updates yet.',
        400
      );
    }
    const res = await fetch(`${this.ctx.baseUrl}/api/projects/${this.ctx.projectId}/tables/${this.table}/rows/${id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${this.ctx.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    return throwIfError(res);
  }

  async delete(): Promise<{ ok: boolean }> {
    const id = this._where.id;
    if (id === undefined) {
      throw new QuartzError(
        'delete() currently requires .where({ id }) — the backend only supports single-row deletes by id, not bulk conditional deletes yet.',
        400
      );
    }
    const res = await fetch(`${this.ctx.baseUrl}/api/projects/${this.ctx.projectId}/tables/${this.table}/rows/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${this.ctx.apiKey}` }
    });
    return throwIfError(res);
  }
}
