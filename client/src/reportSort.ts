import type { ReportRow } from './api';

export const reportColumns = [
  { field: 'date', title: 'Дата' },
  { field: 'kind', title: 'Вид операции' },
  { field: 'count', title: 'Количество' },
  { field: 'kopecks', title: 'Сумма' },
] as const;

export type ReportField = typeof reportColumns[number]['field'];
export type ReportSort = { field: ReportField; direction: 'ascending' | 'descending' };

export const reportOrders = [
  { field: 'date', direction: 'descending', label: 'Сначала новые' },
  { field: 'date', direction: 'ascending', label: 'Сначала старые' },
  { field: 'kopecks', direction: 'descending', label: 'Сначала большие суммы' },
  { field: 'kopecks', direction: 'ascending', label: 'Сначала малые суммы' },
  { field: 'count', direction: 'descending', label: 'Сначала больше операций' },
  { field: 'count', direction: 'ascending', label: 'Сначала меньше операций' },
  { field: 'kind', direction: 'ascending', label: 'Сначала аренда' },
  { field: 'kind', direction: 'descending', label: 'Сначала продажи' },
] as const;

export function sortReports(rows: ReportRow[], { field, direction }: ReportSort) {
  const sign = direction === 'ascending' ? 1 : -1;
  return [...rows].sort((a, b) => {
    // Суммы приходят строками и могут превышать точность Number.
    const left = field === 'kopecks' ? BigInt(a.kopecks) : a[field];
    const right = field === 'kopecks' ? BigInt(b.kopecks) : b[field];
    if (left !== right) return left < right ? -sign : sign;
    if (a.date !== b.date) return a.date > b.date ? -1 : 1;
    return a.kind.localeCompare(b.kind, 'ru');
  });
}
