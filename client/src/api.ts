export type Registry = 'properties' | 'clients' | 'operations';
export type Section = Registry | 'reports';
export type RecordRow = {
  id: number;
  etag?: string;
  kind: string;
  address?: string;
  area?: number | string;
  price?: number;
  name?: string;
  phone?: string;
  email?: string;
  home?: number;
  client?: number;
  status?: string;
  date?: string;
  total?: number;
};
export type Fields = Record<string, string>;
type Choice = { code: string; name: string };
export type Dictionaries = Record<'propertyTypes' | 'clientTypes' | 'operationTypes' | 'operationStatuses', Choice[]>;
export type Summary = Record<Registry, Record<string, number>>;
export type Page = { items: RecordRow[]; total: number; offset: number; limit: number };
export type ReportRow = { date: string; kind: string; count: number; kopecks: string };
export type Report = { items: ReportRow[] };
export type Revision = { version: string; demoAllowed: boolean };

export class ApiError extends Error {
  constructor(message: string, public field?: string, public code?: string) {
    super(message);
  }
}

export function message(error: unknown) {
  return error instanceof ApiError ? error.message : 'Нет связи с сервером. Проверьте подключение и повторите попытку.';
}

async function request<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal, etag?: string): Promise<T> {
  const result = await fetch('/api/' + path, {
    method, signal,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(etag ? { 'If-Match': etag } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (result.status === 204) return undefined as T;
  const data = await result.json();
  if (!result.ok) throw new ApiError(data.error.message, data.error.field, data.error.code);
  const version = result.headers.get('ETag');
  if (version) data.etag = version;
  return data;
}

export const api = {
  summary: () => request<Summary>('overview'),
  dictionaries: () => request<Dictionaries>('dictionaries'),
  page(registry: Registry, filters: Fields, offset = 0, signal?: AbortSignal, limit = 10) {
    const query = new URLSearchParams({ ...filters, offset: String(offset), limit: String(limit) });
    return request<Page>(registry + '?' + query, 'GET', undefined, signal);
  },
  get: (registry: Registry, id: number) => request<RecordRow>(`${registry}/${id}`),
  save: (registry: Registry, fields: Fields, row?: RecordRow) =>
    request<RecordRow>(row ? `${registry}/${row.id}` : registry, row ? 'PUT' : 'POST', fields, undefined, row?.etag),
  remove: (registry: Registry, row: RecordRow) =>
    request<void>(`${registry}/${row.id}`, 'DELETE', undefined, undefined, row.etag),
  revision: () => request<Revision>('revision', 'GET', undefined, AbortSignal.timeout(6000)),
  demo: () => request('demo', 'POST', { confirm: 'demo' }),
  reports: (signal: AbortSignal) => request<Report>('reports', 'GET', undefined, signal),
};
