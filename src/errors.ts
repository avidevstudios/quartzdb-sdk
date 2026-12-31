/**
 * Every failed SDK call rejects with a QuartzError.
 *
 * - `status`: the HTTP status, or 0 when no response was received
 *   (network error, timeout, missing configuration, realtime close).
 * - `code`: a short machine-readable reason when one is known, such as a
 *   Postgres SQLSTATE from the server ("23505"), or "timeout",
 *   "network_error", "session_required", "realtime_closed".
 * - `retryAfter`: seconds to wait, for 429 responses.
 * - `closeCode`: the WebSocket close code, for realtime errors.
 * - `details`: any extra fields the server returned with the error.
 */
export class QuartzError extends Error {
  status: number;
  code?: string;
  retryAfter?: number;
  closeCode?: number;
  details?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code?: string,
    extra: { retryAfter?: number; closeCode?: number; details?: Record<string, unknown> } = {}
  ) {
    super(message);
    this.name = 'QuartzError';
    this.status = status;
    this.code = code;
    this.retryAfter = extra.retryAfter;
    this.closeCode = extra.closeCode;
    this.details = extra.details;
  }
}

export async function parseResponse(res: Response): Promise<any> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const { error, code, ...rest } = body || {};
    const retry = res.headers.get('retry-after');
    throw new QuartzError(error || `Request failed (${res.status})`, res.status, code, {
      retryAfter: retry ? Number(retry) : undefined,
      details: Object.keys(rest).length ? rest : undefined
    });
  }
  return body;
}
