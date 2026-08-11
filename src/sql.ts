import { throwIfError } from './errors';

interface HttpContext {
  baseUrl: string;
  apiKey: string;
  projectId: string | number;
}

export class Sql {
  constructor(private ctx: HttpContext) {}

  /**
   * Raw parameterized SQL against your own project database. Always
   * pass values via `params` ($1, $2, ...) — never string-interpolate
   * user input into `sql` yourself.
   */
  async query<T = any>(sql: string, params: any[] = []): Promise<{ rows: T[]; rowCount: number }> {
    const res = await fetch(`${this.ctx.baseUrl}/api/projects/${this.ctx.projectId}/sql`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.ctx.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql, params })
    });
    return throwIfError(res);
  }
}
