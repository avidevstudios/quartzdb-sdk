export class QuartzError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'QuartzError';
    this.status = status;
    this.code = code;
  }
}

export async function throwIfError(res: Response): Promise<any> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new QuartzError(body.error || `Request failed (${res.status})`, res.status, body.code);
  }
  return body;
}
