import { Context, projectPath, request } from './http';
import type { Row } from './types';

export interface AiQueryResult<T extends Row = Row> {
  question: string;
  /** "rule-based", or "ai" when the server's optional model provider produced the query. */
  engine: 'rule-based' | 'ai';
  sql: string;
  params: unknown[];
  rows: T[];
  truncated: boolean;
}

export class Ai {
  constructor(private ctx: Context) {}

  /**
   * Answers a plain-English question about one table, for example
   * "show rows where priority is greater than 40 and status is done".
   * The query is always a read-only SELECT on that table. Unknown columns
   * and conditions the server cannot understand reject with status 400.
   */
  async query<T extends Row = Row>(table: string, question: string): Promise<AiQueryResult<T>> {
    return request(this.ctx, 'POST', projectPath(this.ctx, `/tables/${encodeURIComponent(table)}/ask`), { body: { question } });
  }
}
