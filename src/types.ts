export interface QuartzConfig {
  apiKey: string;
  baseUrl: string;
  projectId: string | number;
  timeout?: number;
}

export interface QueryResult<T = any> {
  rows: T[];
}

export interface InsertResult<T = any> {
  row: T;
}
