import { QueryBuilder } from './queryBuilder';
import { Storage } from './storage';
import { Email } from './email';
import { Ai } from './ai';
import { Sql } from './sql';
import type { QuartzConfig } from './types';

export class Quartz {
  storage: Storage;
  email: Email;
  ai: Ai;
  sql: Sql;

  private ctx: { baseUrl: string; apiKey: string; projectId: string | number; timeout: number };

  constructor(config: QuartzConfig) {
    if (!config.apiKey) throw new Error('Quartz: apiKey is required');
    if (!config.baseUrl) throw new Error('Quartz: baseUrl is required — point this at your self-hosted Quartz instance');
    if (!config.projectId) throw new Error('Quartz: projectId is required');

    this.ctx = {
      baseUrl: config.baseUrl.replace(/\/$/, ''),
      apiKey: config.apiKey,
      projectId: config.projectId,
      timeout: config.timeout ?? 30000
    };

    this.storage = new Storage(this.ctx);
    this.email = new Email(this.ctx);
    this.ai = new Ai(this.ctx);
    this.sql = new Sql(this.ctx);
  }

  from<T = any>(table: string): QueryBuilder<T> {
    return new QueryBuilder<T>(this.ctx, table);
  }
}
