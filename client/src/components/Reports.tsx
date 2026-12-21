import { useState, useEffect, useMemo } from 'react';
import { ArrowDown, ArrowDownWideNarrow, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight } from 'lucide-react';
import { api, message, type Fields, type Report } from '../api';
import { rubles } from '../registry';
import { reportColumns, reportOrders, sortReports, type ReportField } from '../reportSort';
import { Notice } from './Common';

export function Reports({ revision, related }: { revision: number; related: (filters: Fields) => void }) {
  const [data, show] = useState<Report>();
  const [error, fail] = useState('');
  const [attempt, retry] = useState(0);
  const [order, setOrder] = useState(0);
  const sort = reportOrders[order];
  const rows = useMemo(() => sortReports(data?.items ?? [], sort), [data, sort]);
  function sortBy(field: ReportField) {
    setOrder(reportOrders.findIndex(option => option.field === field && option !== sort));
  }
  useEffect(() => {
    const controller = new AbortController();
    fail('');
    api.reports(controller.signal).then(result => { if (!controller.signal.aborted) show(result); })
      .catch(e => { if (!controller.signal.aborted) fail(message(e)); });
    return () => controller.abort();
  }, [revision, attempt]);

  return <>
    <header>
      <div><div className="eyebrow">Завершённые операции</div><h1>Отчёты</h1></div>
    </header>
    {error ? <Notice retry={() => retry(v => v + 1)}>{error}</Notice> : !data ? <p role="status">Загрузка…</p> :
      <section className="sheet report">
        <div className="sectionTitle"><h2>Сводки за всё время</h2>
          <div className="select reportSort">
            <ArrowDownWideNarrow size={17} aria-hidden="true"/>
            <select aria-label="Сортировка отчётов" value={order} onChange={event => setOrder(Number(event.target.value))}>
              {reportOrders.map(({ label }, index) => <option key={label} value={index}>{label}</option>)}
            </select>
            <ChevronDown size={16} aria-hidden="true"/>
          </div>
        </div>
        {rows.length ? <div className="grid"><table>
          <thead><tr>{reportColumns.map(({ field, title }) => {
            const active = sort.field === field;
            const Icon = !active ? ArrowUpDown : sort.direction === 'ascending' ? ArrowUp : ArrowDown;
            return <th key={field} scope="col" className={field === 'kopecks' ? 'total' : undefined}
              aria-sort={active ? sort.direction : undefined}>
              <button type="button" onClick={() => sortBy(field)}>{title}<Icon size={14} aria-hidden="true"/></button>
            </th>;
          })}<th className="arrow" aria-label="Открыть операции"/></tr></thead>
          <tbody>{rows.map(({ date, kind, count, kopecks }) => {
            const open = () => related({ from: date, to: date, kind, status: 'Завершена' });
            return <tr key={date + kind} tabIndex={0} onClick={open}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }}>
              <td className="date">{date.split('-').reverse().join('.')}</td>
              <td className="kind"><span className={'badge ' + (kind === 'Аренда' ? 'blue' : 'mint')}>{kind}</span></td>
              <td className="count">{count}</td>
              <td className="total">{rubles(kopecks)}</td>
              <td className="arrow"><ChevronRight size={18}/></td>
            </tr>;
          })}</tbody>
        </table></div> : <p>Чтобы появился первый отчёт, сохраните операцию со статусом «Завершена» в разделе «Операции».</p>}
      </section>}
  </>;
}
