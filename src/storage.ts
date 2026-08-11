import { throwIfError } from './errors';

interface HttpContext {
  baseUrl: string;
  apiKey: string;
}

export interface StorageFile {
  key: string;
  size: number;
  lastModified: string;
  url: string;
}

export class Storage {
  constructor(private ctx: HttpContext) {}

  async upload(bucket: string, file: Blob, filename?: string): Promise<{ key: string; bucket: string }> {
    const form = new FormData();
    form.append('file', file, filename);
    const res = await fetch(`${this.ctx.baseUrl}/api/storage/${bucket}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.ctx.apiKey}` },
      body: form
    });
    const body = await throwIfError(res);
    return body.file;
  }

  async list(bucket: string): Promise<StorageFile[]> {
    const res = await fetch(`${this.ctx.baseUrl}/api/storage/${bucket}`, {
      headers: { Authorization: `Bearer ${this.ctx.apiKey}` }
    });
    const body = await throwIfError(res);
    return body.files;
  }

  /**
   * `key` must be the exact stored key returned by upload()/list() —
   * the backend auto-generates a unique filename on upload, so this is
   * usually NOT the same string as the original file name you uploaded.
   */
  async remove(bucket: string, key: string): Promise<{ ok: boolean }> {
    const res = await fetch(`${this.ctx.baseUrl}/api/storage/${bucket}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${this.ctx.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key })
    });
    return throwIfError(res);
  }

  /** Returns a time-limited signed URL (not a permanently public one — see README). */
  async getPublicUrl(bucket: string, key: string): Promise<string> {
    const res = await fetch(`${this.ctx.baseUrl}/api/storage/${bucket}/url?key=${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${this.ctx.apiKey}` }
    });
    const body = await throwIfError(res);
    return body.url;
  }
}
