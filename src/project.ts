import { Context, projectPath, request } from './http';

export interface ProjectStatus {
  container: {
    state: 'running' | 'stopped' | 'missing';
    dockerState: string | null;
    startedAt: string | null;
    uptimeSeconds: number | null;
    hostPort: number | null;
    provisioning: string | null;
  };
  /** Null when the database is not running. */
  database: { sizeBytes: number; rowCounts: Record<string, number | null> } | { reachable: false } | null;
  realtime: { connected: boolean; attempt: number } | null;
  storage: { count: number; bytes: number };
  emailsSentToday: number;
}

export class Project {
  constructor(private ctx: Context) {}

  /** The project, its database info and its tables. */
  async get(): Promise<{ project: any; database: any; tables: any[] }> {
    return request(this.ctx, 'GET', projectPath(this.ctx));
  }

  async status(): Promise<ProjectStatus> {
    return request(this.ctx, 'GET', projectPath(this.ctx, '/status'));
  }

  /**
   * Starts the project database if it is stopped, or restarts it. Resolves
   * once the database accepts connections again. Needs a sessionToken.
   */
  async restart(): Promise<{ previousState: string; status: ProjectStatus }> {
    return request(this.ctx, 'POST', projectPath(this.ctx, '/restart'), { auth: 'session' });
  }
}
