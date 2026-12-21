import { useState, useEffect, useRef } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { api, message, type RecordRow } from '../api';
import { display } from '../registry';

export function Lookup({ field, value, set, filter = false, invalid }: {
  field: 'home' | 'client'; value: string; set: (value: string) => void; filter?: boolean; invalid?: boolean;
}) {
  const home = field === 'home';
  const registry = home ? 'properties' : 'clients';
  const title = home ? 'Объект' : 'Клиент';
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
  useEffect(() => {
    if (!value) { select(undefined); return; }
    let ignore = false;
    api.get(registry, Number(value)).then(r => { if (!ignore) select(r); })
      .catch(() => { if (!ignore) select(undefined); });
    return () => { ignore = true; };
  }, [value, registry]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const outside = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) toggle(false); };
    document.addEventListener('mousedown', outside);
    wait(true);
    fail('');
    const timer = setTimeout(() => {
      api.page(registry, { search }, offset, controller.signal, 20).then(page => {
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
  }, [open, search, offset, registry]);
  const placeholder = filter ? (home ? 'Все объекты' : 'Все клиенты') : (home ? 'Выберите объект' : 'Выберите клиента');
  function choose(row?: RecordRow) {
    set(row ? String(row.id) : '');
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
    <button className="pick" type="button" aria-label={title} aria-expanded={open} aria-invalid={invalid}
      id={filter ? undefined : field} onClick={() => { find(''); move(0); setRows([]); toggle(!open); }}>
      <span>{value ? (selected && String(selected.id) === value ? label(selected) : '№ ' + value) : placeholder}</span>
      <ChevronDown size={16}/>
    </button>
    {open && <div className="choices">
      <div className="search"><Search size={16}/><input autoFocus value={search}
        aria-label={'Поиск — ' + title} placeholder={home ? 'Введите адрес' : 'ФИО или телефон'}
        onChange={e => { find(e.target.value); move(0); setRows([]); }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (rows[0]) choose(rows[0]); } }}/></div>
      {value && <button type="button" onClick={() => choose()}><X size={14}/>Очистить выбор</button>}
      {rows.map(row => <button type="button" key={row.id} onClick={() => choose(row)}>
        <span>{label(row)}<small>№ {row.id} · {home ? display(row, 'area') : display(row, 'phone')}</small></span>
      </button>)}
      {!loading && rows.length < total && !error && <button type="button" onClick={() => move(rows.length)}>Показать ещё</button>}
      {(loading || error || !rows.length) && <p>{loading ? 'Загрузка…' : error || (search ? 'Ничего не найдено' :
        'Сначала добавьте запись в разделе «' + (home ? 'Недвижимость' : 'Клиенты') + '».')}</p>}
    </div>}
  </div>;
}
