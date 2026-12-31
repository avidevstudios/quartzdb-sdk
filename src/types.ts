export interface QuartzConfig {
  /** Your Quartz server, for example http://localhost:3000. */
  baseUrl: string;
  projectId: string | number;
  /** A project API key (sk_live_...). Needed for data, storage, email, AI, SQL and realtime. */
  apiKey?: string;
  /** A session token from Quartz.login. Needed for key management and restart. */
  sessionToken?: string;
  /** Request timeout in milliseconds. Default 30000. */
  timeout?: number;
  /** Custom fetch implementation. Defaults to the global fetch. */
  fetch?: typeof fetch;
  /**
   * WebSocket implementation for realtime. Defaults to the global
   * WebSocket (browsers, Node 22+). On older Node versions pass the
   * WebSocket class from the "ws" package.
   */
  WebSocket?: any;
}

export interface Row {
  [column: string]: any;
}
