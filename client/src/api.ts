export type Registry = 'properties' | 'clients' | 'operations';
export type Section = Registry | 'reports';
export type RecordRow = {
  id: number;
  etag?: string;
  kind: string;
  address?: string;
  apartment?: number;
  purpose?: 'Аренда' | 'Продажа' | null;
  saleStatus?: 'Доступен' | 'В резерве' | 'Продан';
  saleConflict?: boolean;
  owner?: number | null;
  ownerName?: string | null;
  rentStatus?: 'Сдан' | 'В резерве' | 'Свободен' | 'Уточнить срок';
  occupiedThrough?: string | null;
  endDate?: string | null;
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
export type Workspace = {
  version: string; demoAllowed: boolean; summary: Summary; dictionaries: Dictionaries;
};

export class ApiError extends Error {
  field?: string;
  code?: string;
  constructor(message: string, field?: string, code?: string) {
    super(message);
    this.field = field;
    this.code = code;
  }
}

export function message(error: unknown) {
  return error instanceof ApiError ? error.message : 'Нет связи с сервером. Проверьте подключение и повторите попытку.';
}

export type Employee = { login: string; expiresAt: number };
export type Session = Employee | { login: null };
export function createApi(base = '/api/', send: typeof fetch = fetch, expired?: () => void) {
  async function request<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal, etag?: string): Promise<T> {
    const timeout = AbortSignal.timeout(12000);
    const result = await send(base + path, {
      method, credentials: 'same-origin', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(etag ? { 'If-Match': etag } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (result.status === 204) return undefined as T;
    if (!result.headers.get('Content-Type')?.includes('application/json')) {
      throw new ApiError('Сервер вернул неожиданный ответ. Проверьте адрес приложения.');
    }
    const data = await result.json();
    if (result.status === 401 && data.error?.code === 'UNAUTHORIZED') expired?.();
    if (!result.ok) throw new ApiError(data.error.message, data.error.field, data.error.code);
    const version = result.headers.get('ETag');
    if (version) data.etag = version;
    return data;
  }

  return {
    session: (signal?: AbortSignal) => request<Session>('auth/session', 'GET', undefined, signal),
    login: (login: string, password: string) => request<Employee>('auth/login', 'POST', { login, password }),
    logout: () => request<void>('auth/logout', 'POST', {}),
    rental(home: string, from: string, to: string, exclude: number | undefined, signal: AbortSignal) {
      const query = new URLSearchParams({ from, to });
      if (exclude) query.set('exclude', String(exclude));
      return request<{ conflict: { id: number; date: string; endDate: string | null } | null }>(
        `properties/${home}/rental?${query}`, 'GET', undefined, signal);
    },
    workspace: (since = '', signal?: AbortSignal) =>
      request<Workspace | undefined>('workspace' + (since ? '?since=' + encodeURIComponent(since) : ''), 'GET', undefined, signal),
    page(registry: Registry, filters: Fields, offset = 0, signal?: AbortSignal, limit = 10) {
      const query = new URLSearchParams({ ...filters, offset: String(offset), limit: String(limit) });
      return request<Page>(registry + '?' + query, 'GET', undefined, signal);
    },
    get: (registry: Registry, id: number, signal?: AbortSignal) =>
      request<RecordRow>(`${registry}/${id}`, 'GET', undefined, signal),
    save: (registry: Registry, fields: Fields, row?: RecordRow) =>
      request<RecordRow>(row ? `${registry}/${row.id}` : registry, row ? 'PUT' : 'POST', fields, undefined, row?.etag),
    remove: (registry: Registry, row: RecordRow) =>
      request<void>(`${registry}/${row.id}`, 'DELETE', undefined, undefined, row.etag),
    demo: () => request('demo', 'POST', { confirm: 'demo' }),
    reports: (signal: AbortSignal) => request<Report>('reports', 'GET', undefined, signal),
  };
}

export const api = createApi('/api/', fetch, () => window.dispatchEvent(new Event('agency:expired')));
