import { Context, projectPath, request } from './http';
import type { Row } from './types';

export interface SqlResult<T extends Row = Row> {
  rows: T[];
  rowCount: number | null;
  /** True when more than 1000 rows matched; only the first 1000 are returned. */
  truncated: boolean;
  /** Present after CREATE, ALTER or DROP TABLE: how the table list changed. */
  registry?: { added: string[]; updated: string[]; removed: string[]; skipped: string[] };
}

export class Sql {
  constructor(private ctx: Context) {}

  /**
   * Runs one SQL statement against the project database. Pass values in
   * `params` ($1, $2, ...) rather than putting them into the SQL text.
   */
  async query<T extends Row = Row>(sql: string, params: unknown[] = []): Promise<SqlResult<T>> {
    return request(this.ctx, 'POST', projectPath(this.ctx, '/sql'), { body: { sql, params } });
  }
}
