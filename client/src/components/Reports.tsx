import { useState, useEffect } from 'react';
import { ArrowDownWideNarrow, ChevronRight } from 'lucide-react';
import { api, message, type Fields, type Report } from '../api';
import { rubles } from '../registry';
import { Notice } from './Common';

export function Reports({ revision, related }: { revision: number; related: (filters: Fields) => void }) {
  const [data, show] = useState<Report>();
  const [error, fail] = useState('');
  const [attempt, retry] = useState(0);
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
          <span><ArrowDownWideNarrow size={17}/>Сначала новые</span></div>
        {data.items.length ? <div className="grid"><table>
          <thead><tr><th aria-sort="descending">Дата</th><th>Вид операции</th><th>Количество</th>
            <th className="total">Сумма</th><th className="arrow" aria-label="Открыть операции"/></tr></thead>
          <tbody>{data.items.map(({ date, kind, count, kopecks }) => {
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
        </table></div> : <p>Пока нет завершённых операций.</p>}
      </section>}
  </>;
}
