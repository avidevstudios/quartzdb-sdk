import { Context, projectPath, request } from './http';

export interface ApiKeyInfo {
  id: number;
  key_prefix: string;
  created_at: string;
}

/** API key management. Needs a sessionToken; API keys cannot manage keys. */
export class Keys {
  constructor(private ctx: Context) {}

  async list(): Promise<ApiKeyInfo[]> {
    const body = await request(this.ctx, 'GET', projectPath(this.ctx, '/api-keys'), { auth: 'session' });
    return body.keys;
  }

  /** Creates a key. The full key is returned only once; store it safely. */
  async create(): Promise<{ apiKey: string; keyPrefix: string }> {
    const body = await request(this.ctx, 'POST', projectPath(this.ctx, '/api-keys'), { auth: 'session' });
    return { apiKey: body.apiKey, keyPrefix: body.keyPrefix };
  }

  /** Revokes a key. It stops working at once, and realtime connections using it are closed. */
  async revoke(keyId: number | string): Promise<{ revoked: boolean; keyId: number }> {
    return request(this.ctx, 'DELETE', projectPath(this.ctx, `/api-keys/${encodeURIComponent(String(keyId))}`), { auth: 'session' });
  }
}
