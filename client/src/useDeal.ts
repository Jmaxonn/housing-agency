import { useEffect, useState } from 'react';
import { api, type Fields, type RecordRow } from './api';
import { formatDay, validDate } from './registry';

export function useDeal(active: boolean, values: Fields, row: RecordRow | undefined, revision: number) {
  const { home, kind, date, endDate, status } = values;
  const [property, setProperty] = useState<RecordRow>();
  const [conflict, setConflict] = useState('');
  const [checking, check] = useState(false);
  useEffect(() => {
    if (!active || !home) { setProperty(undefined); return; }
    const controller = new AbortController();
    const { signal } = controller;
    api.get('properties', Number(home), signal)
      .then(p => { if (!signal.aborted) setProperty(p); })
      .catch(() => { if (!signal.aborted) setProperty(undefined); });
    return () => controller.abort();
  }, [active, home, revision]);

  useEffect(() => {
    setConflict('');
    check(false);
    if (!active || !home || kind !== 'Аренда' || status === 'Отменена' ||
        !validDate(date) || !validDate(endDate) || endDate < date) return;
    const controller = new AbortController();
    const { signal } = controller;
    check(true);
    api.rental(home, date, endDate, row?.id, signal).then(({ conflict: overlap }) => {
      if (signal.aborted || !overlap) return;
      setConflict(overlap.endDate
        ? `Занято с ${formatDay(overlap.date)} по ${formatDay(overlap.endDate)} включительно. Операция № ${overlap.id}.`
        : `Уточните последний день аренды в операции № ${overlap.id}.`);
    }).catch(() => {
      // При недоступности предварительной проверки окончательное решение примет БД.
    }).finally(() => { if (!signal.aborted) check(false); });
    return () => controller.abort();
  }, [active, home, kind, date, endDate, status, row?.id, revision]);

  const existing = row && String(row.home) === home && row.kind === kind;
  const historical = existing && (row.status === 'Завершена' || status === 'Отменена');
  const source = historical ? row : String(property?.id) === home ? property : undefined;
  const manual = historical && !row.owner;
  return { owner: manual ? Number(values.owner) || undefined : source?.owner, ownerName: source?.ownerName,
    manual, saleConflict: source?.saleConflict, conflict, checking };
}
