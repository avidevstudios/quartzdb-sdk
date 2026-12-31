import { QueryBuilder } from './queryBuilder';
import { Storage } from './storage';
import { Email } from './email';
import { Ai } from './ai';
import { Sql } from './sql';
import { Keys } from './keys';
import { Project } from './project';
import { Realtime } from './realtime';
import { QuartzError, parseResponse } from './errors';
import { Context, SESSION_COOKIE } from './http';
import type { QuartzConfig, Row } from './types';

export interface LoginResult {
  sessionToken: string;
  user: { id: number; email: string };
}

export class Quartz {
  readonly storage: Storage;
  readonly email: Email;
  readonly ai: Ai;
  readonly sql: Sql;
  readonly keys: Keys;
  readonly project: Project;
  readonly realtime: Realtime;

  private ctx: Context;

  constructor(config: QuartzConfig) {
    if (!config || !config.baseUrl) throw new QuartzError('Quartz: baseUrl is required', 0, 'invalid_config');
    if (!config.projectId) throw new QuartzError('Quartz: projectId is required', 0, 'invalid_config');
    if (!config.apiKey && !config.sessionToken) {
      throw new QuartzError('Quartz: an apiKey or a sessionToken is required', 0, 'invalid_config');
    }
    const fetchImpl = config.fetch || globalThis.fetch;
    if (!fetchImpl) throw new QuartzError('Quartz: no fetch implementation found; pass one as the fetch option', 0, 'invalid_config');

    this.ctx = {
      baseUrl: config.baseUrl.replace(/\/+$/, ''),
      projectId: config.projectId,
      apiKey: config.apiKey,
      sessionToken: config.sessionToken,
      timeout: config.timeout ?? 30000,
      fetch: fetchImpl.bind(globalThis),
      WebSocket: config.WebSocket
    };

    this.storage = new Storage(this.ctx);
    this.email = new Email(this.ctx);
    this.ai = new Ai(this.ctx);
    this.sql = new Sql(this.ctx);
    this.keys = new Keys(this.ctx);
    this.project = new Project(this.ctx);
    this.realtime = new Realtime(this.ctx);
  }

  /** Starts a query on a table. */
  from<T extends Row = Row>(table: string): QueryBuilder<T> {
    return new QueryBuilder<T>(this.ctx, table);
  }

  /**
   * Logs in with an email and password and returns a session token for the
   * sessionToken option. For server-side use (Node): browsers do not expose
   * the session cookie to scripts, and already send it on their own.
   */
  static async login(options: { baseUrl: string; email: string; password: string; fetch?: typeof fetch }): Promise<LoginResult> {
    const fetchImpl = options.fetch || globalThis.fetch;
    const res = await fetchImpl(`${options.baseUrl.replace(/\/+$/, '')}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: options.email, password: options.password })
    });
    const body = await parseResponse(res);
    const setCookie = res.headers.get('set-cookie') || '';
    const match = setCookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
    if (!match) {
      throw new QuartzError('Login succeeded but no session cookie was readable (this helper is for server-side use)', res.status, 'no_session_cookie');
    }
    return { sessionToken: decodeURIComponent(match[1]), user: body.user };
  }
}
