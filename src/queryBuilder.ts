import { QuartzError } from './errors';
import { Context, projectPath, request } from './http';
import type { Row } from './types';

/**
 * A chainable query on one table. Nothing is sent until the builder is
 * awaited, so `await db.from('tasks').select('id', 'title').where({ done: false }).limit(10)`
 * runs a single request. Filtering, ordering, limits and column selection
 * all happen on the server.
 */
export class QueryBuilder<T extends Row = Row> implements PromiseLike<T[]> {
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

  /** Equality filters, combined with AND: `{ status: 'open', done: false }`. */
  where(conditions: Record<string, unknown>): this {
    Object.assign(this._where, conditions);
    return this;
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

  private requireId(action: string): string {
    const id = this._where.id;
    if (id === undefined || id === null) {
      throw new QuartzError(`${action}() needs .where({ id }): rows are updated and deleted one at a time, by id.`, 0, 'id_required');
    }
    return encodeURIComponent(String(id));
  }

  /** Updates the row matched by `.where({ id })` and returns it. */
  async update(data: Partial<T>): Promise<T> {
    const body = await request(this.ctx, 'PATCH', this.rowsPath(`/${this.requireId('update')}`), { body: data });
    return body.row;
  }

  /** Deletes the row matched by `.where({ id })`. */
  async delete(): Promise<{ ok: boolean }> {
    return request(this.ctx, 'DELETE', this.rowsPath(`/${this.requireId('delete')}`));
  }
}
