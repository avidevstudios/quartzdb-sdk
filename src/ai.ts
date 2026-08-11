import { throwIfError } from './errors';

interface HttpContext {
  baseUrl: string;
  apiKey: string;
  projectId: string | number;
}

export interface AiQueryResult<T = any> {
  question: string;
  sql: string;
  rows: T[];
}

export class Ai {
  constructor(private ctx: HttpContext) {}

  /**
   * Natural-language query against ONE table's data. Note this takes a
   * table name — the backend's AI query engine is table-scoped (a
   * deterministic rule-based NL→SQL compiler, not a general-purpose
   * cross-table LLM router).
   */
  async query<T = any>(table: string, question: string): Promise<AiQueryResult<T>> {
    const res = await fetch(`${this.ctx.baseUrl}/api/projects/${this.ctx.projectId}/tables/${table}/ask`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.ctx.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ question })
    });
    return throwIfError(res);
  }
}
