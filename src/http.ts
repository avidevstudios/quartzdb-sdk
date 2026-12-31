import { QuartzError, parseResponse } from './errors';

export interface Context {
  baseUrl: string;
  projectId: string | number;
  apiKey?: string;
  sessionToken?: string;
  timeout: number;
  fetch: typeof fetch;
  WebSocket?: any;
}

export const SESSION_COOKIE = 'quartz_session';

export interface RequestOptions {
  body?: unknown;
  form?: FormData;
  query?: Record<string, string | undefined>;
  /** 'session' for endpoints that only accept a logged-in session. */
  auth?: 'any' | 'session';
}

export function projectPath(ctx: Context, path = ''): string {
  return `/api/projects/${encodeURIComponent(String(ctx.projectId))}${path}`;
}

export function authHeaders(ctx: Context, auth: 'any' | 'session'): Record<string, string> {
  if (auth === 'session') {
    if (!ctx.sessionToken) {
      throw new QuartzError(
        'This method needs a sessionToken (from Quartz.login); API keys cannot manage keys or restart projects.',
        0,
        'session_required'
      );
    }
    return { Cookie: `${SESSION_COOKIE}=${ctx.sessionToken}` };
  }
  if (ctx.apiKey) return { Authorization: `Bearer ${ctx.apiKey}` };
  if (ctx.sessionToken) return { Cookie: `${SESSION_COOKIE}=${ctx.sessionToken}` };
  return {};
}

export async function request<T = any>(ctx: Context, method: string, path: string, opts: RequestOptions = {}): Promise<T> {
  const url = new URL(ctx.baseUrl + path);
  for (const [k, v] of Object.entries(opts.query || {})) {
    if (v !== undefined) url.searchParams.set(k, v);
  }

  const headers: Record<string, string> = authHeaders(ctx, opts.auth || 'any');
  let body: BodyInit | undefined;
  if (opts.form) {
    body = opts.form;
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ctx.timeout);
  let res: Response;
  try {
    res = await ctx.fetch(url.toString(), { method, headers, body, signal: controller.signal, credentials: 'include' });
  } catch (err: any) {
    if (controller.signal.aborted) throw new QuartzError(`Request timed out after ${ctx.timeout} ms`, 0, 'timeout');
    throw new QuartzError(`Network error: ${err?.message || err}`, 0, 'network_error');
  } finally {
    clearTimeout(timer);
  }
  return parseResponse(res);
}
