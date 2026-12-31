import { QuartzError } from './errors';
import { Context, projectPath, request } from './http';
import type { Row } from './types';

/** Result of a bulk `update()`, for any filter other than a single id. */
export interface BulkUpdateResult {
  /** How many rows were changed. */
  updated: number;
}

/** Result of `delete()`. */
export interface DeleteResult {
  ok: true;
  /** How many rows were deleted: 1 for a delete by id. */
  deleted: number;
}

type Filter = Record<string, unknown>;

/** True when the filter type is exactly `{ id: <one value> }`. */
type IsIdOnly<W> = [keyof W] extends ['id']
  ? ['id'] extends [keyof W]
    ? W extends { id: readonly unknown[] }
      ? false
      : true
    : false
  : false;

/** `update()` resolves to the row for `.where({ id })`, otherwise to `{ updated }`. */
export type UpdateResult<T extends Row, W> = IsIdOnly<W> extends true ? T : BulkUpdateResult;

/**
 * A chainable query on one table. Nothing is sent until the builder is
 * awaited, so `await db.from('tasks').select('id', 'title').where({ done: false }).limit(10)`
 * runs a single request. Filtering, ordering, limits and column selection
 * all happen on the server.
 */
export class QueryBuilder<T extends Row = Row, W extends Filter = {}> implements PromiseLike<T[]> {
  private _columns: string[] = [];
  private _where: Record<string, unknown> = {};
  private _orderBy?: { column: string; dir: 'asc' | 'desc' };
  private _limit?: number;

  constructor(private ctx: Context, private table: string) {}

  private rowsPath(suffix = ''): string {
    return projectPath(this.ctx, `/tables/${encodeURIComponent(this.table)}/rows${suffix}`);
  }

  /** Return only these columns. With no arguments, every column is returned. */
  select(...columns: string[]): this {
    this._columns = columns;
    return this;
  }

  /**
   * Equality filters, combined with AND: `{ status: 'open', done: false }`.
   * An array matches any of its values: `{ id: [3, 4, 5] }`. Calling where()
   * again adds to the filter.
   */
  where<W2 extends Filter>(conditions: W2): QueryBuilder<T, W & W2> {
    Object.assign(this._where, conditions);
    return this as unknown as QueryBuilder<T, W & W2>;
  }

  orderBy(column: string, dir: 'asc' | 'desc' = 'asc'): this {
    this._orderBy = { column, dir };
    return this;
  }

  /** At most 500. The server returns 200 rows when no limit is set. */
  limit(n: number): this {
    this._limit = n;
    return this;
  }

  private async execSelect(): Promise<T[]> {
    const body = await request(this.ctx, 'GET', this.rowsPath(), {
      query: {
        select: this._columns.length ? this._columns.join(',') : undefined,
        where: Object.keys(this._where).length ? JSON.stringify(this._where) : undefined,
        orderBy: this._orderBy?.column,
        dir: this._orderBy?.dir,
        limit: this._limit !== undefined ? String(this._limit) : undefined
      }
    });
    return body.rows;
  }

  then<TResult1 = T[], TResult2 = never>(
    onfulfilled?: ((value: T[]) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): PromiseLike<TResult1 | TResult2> {
    return this.execSelect().then(onfulfilled, onrejected);
  }

  /** Fetches one row by its id. Rejects with status 404 if it does not exist. */
  async getById(id: number | string): Promise<T> {
    const body = await request(this.ctx, 'GET', this.rowsPath(`/${encodeURIComponent(String(id))}`));
    return body.row;
  }

  /** Inserts one row and returns it, including id and created_at. */
  async insert(data: Partial<T>): Promise<T> {
    const body = await request(this.ctx, 'POST', this.rowsPath(), { body: data });
    return body.row;
  }

  /** The id when the filter is exactly one id, otherwise undefined. */
  private singleId(): string | undefined {
    const keys = Object.keys(this._where);
    const id = this._where.id;
    if (keys.length !== 1 || keys[0] !== 'id') return undefined;
    if (id === null || id === undefined || typeof id === 'object') return undefined;
    return encodeURIComponent(String(id));
  }

  private requireFilter(action: string): void {
    if (!Object.keys(this._where).length) {
      throw new QuartzError(
        `${action}() needs a filter, for example .where({ done: true }). An empty filter would change every row, so it is refused.`,
        0,
        'filter_required'
      );
    }
  }

  /**
   * With `.where({ id })`, updates that row and resolves to it (404 if it
   * does not exist). With any other filter, updates every matching row and
   * resolves to `{ updated }`. The server refuses filters that match more
   * than its bulk limit (1000 rows by default) and then changes nothing.
   */
  async update(data: Partial<T>): Promise<UpdateResult<T, W>> {
    this.requireFilter('update');
    const id = this.singleId();
    if (id !== undefined) {
      const body = await request(this.ctx, 'PATCH', this.rowsPath(`/${id}`), { body: data });
      return body.row;
    }
    const body = await request(this.ctx, 'PATCH', this.rowsPath(), { body: { where: this._where, values: data } });
    return { updated: body.updated } as UpdateResult<T, W>;
  }

  /**
   * Deletes the rows matched by the filter and resolves to
   * `{ ok: true, deleted }`. With `.where({ id })` it rejects with 404 when
   * the row does not exist; with other filters, no match means `deleted: 0`.
   */
  async delete(): Promise<DeleteResult> {
    this.requireFilter('delete');
    const id = this.singleId();
    if (id !== undefined) {
      await request(this.ctx, 'DELETE', this.rowsPath(`/${id}`));
      return { ok: true, deleted: 1 };
    }
    const body = await request(this.ctx, 'DELETE', this.rowsPath(), { body: { where: this._where } });
    return { ok: true, deleted: body.deleted };
  }
}
