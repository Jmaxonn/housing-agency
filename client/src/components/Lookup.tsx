import { useState, useEffect, useRef } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { api, message, type RecordRow } from '../api';
import { display, formatDay, saleBlocked } from '../registry';

export function Lookup({ field, value, set, filter = false, invalid, revision, purpose, original, caption, exclude }: {
  field: 'home' | 'client' | 'owner'; value: string; set: (value: string, selected?: RecordRow) => void; filter?: boolean; invalid?: boolean;
  caption?: string; exclude?: number | null;
  revision: number;
  purpose?: string; original?: RecordRow;
}) {
  const home = field === 'home';
  const registry = home ? 'properties' : 'clients';
  const title = caption || (home ? 'Объект' : 'Клиент');
  const [selected, select] = useState<RecordRow>();
  const [rows, setRows] = useState<RecordRow[]>([]);
  const [open, toggle] = useState(false);
  const [search, find] = useState('');
  const [offset, move] = useState(0);
  const [total, count] = useState(0);
  const [error, fail] = useState('');
  const [loading, wait] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const label = (row: RecordRow) => display(row, field);
  const unavailable = (row: RecordRow): boolean => home
    ? !filter && (!row.purpose || (!!purpose && purpose !== row.purpose) || saleBlocked(row, original))
    : row.id === exclude;
  const role = field === 'owner' ? (purpose === 'Аренда' ? 'Арендодатель' : 'Продавец')
    : purpose === 'Аренда' ? 'Арендатор' : 'Покупатель';
  useEffect(() => {
    if (!value) { select(undefined); return; }
    const controller = new AbortController();
    api.get(registry, Number(value), controller.signal).then(r => { if (!controller.signal.aborted) select(r); })
      .catch(() => { if (!controller.signal.aborted) select(undefined); });
    return () => controller.abort();
  }, [value, registry, revision]);
  useEffect(() => { move(0); }, [revision]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const outside = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) toggle(false); };
    document.addEventListener('mousedown', outside);
    wait(true);
    fail('');
    const timer = setTimeout(() => {
      const query: Record<string, string> = purpose ? (home ? { purpose } : { kind: role }) :
        field === 'owner' ? { owners: '1' } : {};
      api.page(registry, { search, ...query }, offset, controller.signal, 20).then(page => {
        if (controller.signal.aborted) return;
        setRows(old => offset ? [...old, ...page.items] : page.items);
        count(page.total);
      }).catch(e => { if (!controller.signal.aborted) fail(message(e)); })
        .finally(() => { if (!controller.signal.aborted) wait(false); });
    }, search ? 180 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
      document.removeEventListener('mousedown', outside);
    };
  }, [open, search, offset, registry, revision, purpose, role, field]);
  const placeholder = filter ? (home ? 'Все объекты' : 'Все участники') :
    home ? 'Выберите объект' : field === 'owner' ? 'Выберите владельца' : !purpose ? 'Сначала выберите вид операции' : 'Выберите клиента';
  function choose(row?: RecordRow) {
    set(row ? String(row.id) : '', row);
    select(row);
    toggle(false);
    ref.current?.querySelector('button')?.focus();
  }
  return <div ref={ref} className="lookup" onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) toggle(false);
  }} onKeyDown={event => {
    if (open && event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); toggle(false); ref.current?.querySelector('button')?.focus();
    }
  }}>
    <button className="pick" type="button" aria-label={title} disabled={!filter && field === 'client' && !purpose} aria-expanded={open} aria-invalid={invalid}
      aria-describedby={invalid ? field + '-error' : undefined}
      id={filter ? undefined : field} onClick={() => { find(''); move(0); setRows([]); toggle(!open); }}>
      <span>{value ? (selected && String(selected.id) === value ? label(selected) : '№ ' + value) : placeholder}</span>
      <ChevronDown size={16}/>
    </button>
    {open && <div className="choices">
      <div className="search"><Search size={16}/><input autoFocus value={search}
        aria-label={'Поиск — ' + title} placeholder={home ? 'Введите адрес' : 'ФИО или телефон'}
        onChange={e => { find(e.target.value); move(0); setRows([]); }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (rows[0] && !unavailable(rows[0])) choose(rows[0]); } }}/></div>
      {value && <button type="button" onClick={() => choose()}><X size={14}/>Очистить выбор</button>}
      {rows.map(row => <button type="button" key={row.id} disabled={unavailable(row)} onClick={() => choose(row)}>
        <span>{label(row)}<small>№ {row.id} · {home
          ? [row.purpose, display(row, 'listingStatus')].filter(Boolean).join(' · ') + (row.occupiedThrough ? ' по ' + formatDay(row.occupiedThrough) : '')
          : row.kind + ' · ' + display(row, 'phone') + (row.id === exclude ? ' · владелец' : '')}</small></span>
      </button>)}
      {!loading && rows.length < total && !error && <button type="button" onClick={() => move(rows.length)}>Показать ещё</button>}
      {(loading || error || !rows.length) && <p>{loading ? 'Загрузка…' : error || (search ? 'Ничего не найдено' :
        'Сначала добавьте запись в разделе «' + (home ? 'Недвижимость' : 'Клиенты') + '».')}</p>}
    </div>}
    {home && !invalid && selected && String(selected.id) === value && unavailable(selected) &&
      <small className="error" role="alert">{!selected.purpose ? 'Укажите владельца в карточке недвижимости.' :
        purpose && selected.purpose !== purpose ? 'Назначение объекта изменилось. Выберите другой объект.' :
        selected.saleStatus === 'Продан' ? 'Объект уже продан.' :
        'Объект в резерве. Откройте запланированную продажу.'}</small>}
  </div>;
}
