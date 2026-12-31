import { Context, projectPath, request } from './http';

export interface StorageFile {
  /** The object key inside the bucket. */
  key: string;
  size: number;
  lastModified: string;
  /** A signed download URL, valid for one hour. */
  url: string;
}

/**
 * Files are stored per project. Bucket names are 1 to 63 characters of
 * lowercase letters, digits, "-" and "_", starting with a letter or digit.
 */
export class Storage {
  constructor(private ctx: Context) {}

  private bucketPath(bucket: string, suffix = ''): string {
    return projectPath(this.ctx, `/storage/${encodeURIComponent(bucket)}${suffix}`);
  }

  /**
   * Uploads a file (50 MB at most). The server stores it under a new
   * unique key, which is returned; keep it to download or delete the file.
   */
  async upload(bucket: string, file: Blob, filename?: string): Promise<{ key: string; bucket: string }> {
    const form = new FormData();
    if (filename !== undefined) form.append('file', file, filename);
    else form.append('file', file);
    const body = await request(this.ctx, 'POST', this.bucketPath(bucket), { form });
    return body.file;
  }

  async list(bucket: string): Promise<StorageFile[]> {
    const body = await request(this.ctx, 'GET', this.bucketPath(bucket));
    return body.files;
  }

  async remove(bucket: string, key: string): Promise<{ ok: boolean }> {
    return request(this.ctx, 'DELETE', this.bucketPath(bucket), { body: { key } });
  }

  /** Returns a signed download URL, valid for one hour. */
  async getSignedUrl(bucket: string, key: string): Promise<string> {
    const body = await request(this.ctx, 'GET', this.bucketPath(bucket, '/url'), { query: { key } });
    return body.url;
  }

  /** @deprecated Use getSignedUrl. The URL is signed and expires; it is not public. */
  async getPublicUrl(bucket: string, key: string): Promise<string> {
    return this.getSignedUrl(bucket, key);
  }
}
