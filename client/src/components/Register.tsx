import { useEffect, useState } from 'react';
import { BadgeCheck, Building2, ChevronLeft, ChevronRight, DoorOpen, House, UserKey, ListFilter,
  Plus, RotateCcw, Search, SearchX, Users, UserRound, Handshake, KeyRound, ScrollText, BriefcaseBusiness } from 'lucide-react';
import { api, ApiError, message, type Dictionaries, type Fields, type Page, type RecordRow, type Registry, type Summary } from '../api';
import { config, display, formatDay, label, options, listingStatuses, validDate } from '../registry';
import { Architecture } from './Illustrations';
import { Notice, Select } from './Common';
import { Lookup } from './Lookup';
import { RecordPanel } from './RecordPanel';

const smallIcons = { 'Квартира': Building2, 'Дом': House, 'Комната': DoorOpen };
const icons = { clients: [Users, Handshake, BriefcaseBusiness, KeyRound, UserKey],
  operations: [ScrollText, Handshake, KeyRound, BadgeCheck] };

function Totals({ registry, summary }: { registry: Registry; summary: Summary }) {
  return <div className={'stats ' + registry}>{config[registry].stats.map(([key, title], index) => {
    const Icon = registry === 'properties' ? null : icons[registry][index];
    return <article key={key} className={'tone' + index}>
      <div><span>{title}</span><strong>{(summary[registry][key] || 0).toLocaleString('ru-RU')}</strong></div>
      {Icon ? <Icon className="statIcon" strokeWidth={1.5}/> : <Architecture type={key}/>}
    </article>;
  })}</div>;
}

function Cell({ registry, row, field }: { registry: Registry; row: RecordRow; field: string }) {
  const value = display(row, field);
  if (field === 'listingStatus') {
    const tone = value === 'Сдан' ? 'purple' : value === 'Продан' ? 'gray' :
      ['Свободен', 'Доступен'].includes(value) ? 'mint' : 'orange';
    return <><span className={'badge ' + tone}>{value}</span>
      {row.occupiedThrough && <small className="subline">по {formatDay(row.occupiedThrough)}</small>}</>;
  }
  if (registry === 'operations' && field === 'client') {
    return <div className="participants">
      <small>{label(registry, 'owner', row.kind)}</small>{row.ownerName || 'Не указан'}
      <small>{label(registry, 'client', row.kind)}</small>{value}
    </div>;
  }
  if (field === 'date' && row.kind === 'Аренда') {
    return <>{value}<small className="subline">{row.endDate ? 'по ' + formatDay(row.endDate) : 'Срок не указан'}</small></>;
  }
  if (field === 'purpose') return <strong>{value}</strong>;
  if (field === 'kind' || field === 'status') {
    const tone = ['Дом', 'Арендатор', 'Аренда', 'Планируется'].includes(value) ? 'blue' :
      ['Комната', 'Продавец'].includes(value) ? 'orange' : value === 'Отменена' ? 'gray' :
      value === 'Арендодатель' ? 'purple' : 'mint';
    return <span className={'badge ' + tone}>{value}</span>;
  }
  if (field === 'name' || field === 'address' || field === 'home') {
    const Icon = registry === 'clients' ? UserRound : smallIcons[row.kind as keyof typeof smallIcons] || House;
    return <div className="rowName"><Icon size={18}/><span>{value}
      {registry === 'properties' && <small className="subline">{row.ownerName ? 'Владелец · ' + row.ownerName :
        row.saleConflict ? 'Проверьте продажи' : 'Владелец не указан'}</small>}</span></div>;
  }
  return value;
}

function Pagination({ page, jump }: { page: Page; jump: (offset: number) => void }) {
  const current = page.offset / page.limit;
  const count = Math.max(1, Math.ceil(page.total / page.limit));
  const start = Math.max(0, Math.min(current - 1, count - 3));
  return <footer>
    <span>Записей: <b>{page.total.toLocaleString('ru-RU')}</b></span>
    <div className="pages">
      <button disabled={!current} aria-label="Предыдущая страница" onClick={() => jump(page.offset - page.limit)}><ChevronLeft size={17}/></button>
      {Array.from({ length: Math.min(count, 3) }, (_, n) => start + n).map(n =>
        <button key={n} aria-current={current === n ? 'page' : undefined} onClick={() => jump(n * page.limit)}>{n + 1}</button>)}
      <button disabled={current + 1 >= count} aria-label="Следующая страница" onClick={() => jump(page.offset + page.limit)}><ChevronRight size={17}/></button>
    </div>
  </footer>;
}

export function Register({ registry, summary, dictionaries, initial, related, refresh, revision }: {
  registry: Registry; summary: Summary; dictionaries: Dictionaries; initial: Fields; revision: number;
  related: (fields: Fields) => void; refresh: (notice: string) => void;
}) {
  const settings = config[registry];
  const [filters, setFilters] = useState(initial);
  const [offset, move] = useState(0);
  const [page, show] = useState<Page>();
  const [version, reload] = useState(0);
  const [error, fail] = useState('');
  const [loading, wait] = useState(false);
  const [panel, open] = useState<{ row?: RecordRow }>();
  const [reading, read] = useState(false);
  const [detailError, reportDetailError] = useState('');
  const invalidPeriod = [filters.from, filters.to].some(day => day && !validDate(day))
    ? 'Укажите существующие даты в пределах четырёхзначного года.'
    : filters.from && filters.to && filters.from > filters.to
      ? 'Начальная дата позже конечной. Исправьте период или сбросьте фильтры.' : '';
  const filtered = Object.values(filters).some(Boolean);
  function filter(key: string, value: string) {
    setFilters(prev => ({ ...prev, [key]: value })); move(0);
  }
  function reset() { setFilters({}); move(0); }
  useEffect(() => {
    if (invalidPeriod) { wait(false); return; }
    const controller = new AbortController();
    wait(true); fail('');
    const timer = setTimeout(() => {
      api.page(registry, filters, offset, controller.signal).then(result => {
        if (controller.signal.aborted) return;
        if (offset > 0 && !result.items.length) move(Math.max(0, Math.ceil(result.total / 10) - 1) * 10);
        else show(result);
      }).catch(e => { if (!controller.signal.aborted) fail(message(e)); })
        .finally(() => { if (!controller.signal.aborted) wait(false); });
    }, filters.search ? 160 : 0);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [filters, registry, invalidPeriod, offset, version, revision]);
  async function detail(id: number) {
    if (reading) return;
    read(true);
    reportDetailError('');
    try { open({ row: await api.get(registry, id) }); }
    catch (e) {
      if (e instanceof ApiError && e.code === 'NOT_FOUND') {
        reportDetailError('Запись уже удалена. Список обновлён.');
        reload(v => v + 1);
      } else fail(message(e));
    }
    finally { read(false); }
  }

  return <>
    <header>
      <div><div className="eyebrow">Рабочее место сотрудника</div><h1>{settings.title}</h1></div>
      <button className="primary add" aria-label={settings.action} onClick={() => open({})}><Plus size={19}/><span>{settings.action}</span></button>
    </header>
    <Totals summary={summary} registry={registry}/>
    <section className={'sheet ' + registry} aria-label={settings.title}>
      <div className="filters">
        <div className="search"><Search size={19}/><input aria-label={settings.search} type="search" value={filters.search || ''}
          placeholder={settings.search} onChange={event => filter('search', event.target.value)}/></div>
        <div className="kindFilter"><ListFilter size={17}/><Select label={label(registry, 'kind')} value={filters.kind || ''}
          placeholder={settings.all} options={options(registry, 'kind', dictionaries)} onChange={v => filter('kind', v)}/></div>
        {registry === 'properties' && <>
          <Select label="Назначение" value={filters.purpose || ''} placeholder="Назначение"
            options={dictionaries.operationTypes} onChange={purpose => {
              setFilters(prev => ({ ...prev, purpose, listingStatus: '' })); move(0);
            }}/>
          <Select label="Статус объекта" value={filters.listingStatus || ''} placeholder="Все статусы"
            options={listingStatuses(filters.purpose)} onChange={v => filter('listingStatus', v)}/>
        </>}
        {registry === 'operations' && <>
          <Select label="Статус" value={filters.status || ''} placeholder="Все статусы"
            options={dictionaries.operationStatuses} onChange={v => filter('status', v)}/>
          <Lookup field="home" value={filters.home || ''} set={v => filter('home', v)} revision={revision} filter/>
          <Lookup field="client" value={filters.client || ''} set={v => filter('client', v)} revision={revision} filter/>
          {['from', 'to'].map(key => <label key={key} className="period">{key === 'from' ? 'С' : 'По'}
            <input type="date" aria-label={key === 'from' ? 'С даты' : 'По дату'} value={filters[key] || ''}
              onChange={e => filter(key, e.target.value)}/></label>)}
        </>}
        <button className="reset" onClick={reset}><RotateCcw size={16}/>Сбросить</button>
      </div>
      {detailError && <Notice>{detailError} <button type="button" onClick={() => reportDetailError('')}>Закрыть</button></Notice>}
      {invalidPeriod ? <Notice>{invalidPeriod}</Notice>
        : error && <Notice retry={() => reload(v => v + 1)}>{error}</Notice>}
      <div className="grid" aria-busy={loading}>
        <table>
          <thead><tr>{settings.fields.map(key => <th key={key} className={key}>{key === 'client' ? 'Участники' :
            label(registry, key)}</th>)}<th className="arrow" aria-label="Открыть"/></tr></thead>
          <tbody>{page?.items.map(row => <tr key={row.id} tabIndex={0} onClick={() => detail(row.id)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); detail(row.id); } }}>
            {settings.fields.map(key => <td data-field={label(registry, key)} key={key} className={key}>
              <Cell registry={registry} row={row} field={key}/>
            </td>)}
            <td className="arrow"><ChevronRight size={18}/></td>
          </tr>)}</tbody>
        </table>
      </div>
      {!page?.items.length && !error && !invalidPeriod && <div className="empty">
        {loading ? 'Загрузка…' : <><SearchX size={32}/><strong>{filtered ? 'Ничего не найдено' : 'Записей пока нет'}</strong>
          {filtered ? <button className="linkButton" onClick={reset}>Сбросить фильтры</button> :
            <button className="linkButton" onClick={() => open({})}>{settings.action}</button>}</>}
      </div>}
      {page && <Pagination page={page} jump={n => { if (!invalidPeriod) move(n); }}/>}
    </section>
    {panel && <RecordPanel registry={registry} initial={panel.row} filters={filters} dictionaries={dictionaries} revision={revision}
      close={() => open(undefined)} saved={msg => { open(undefined); refresh(msg); }}
      related={id => related({ [registry === 'properties' ? 'home' : 'client']: String(id) })}/>}
  </>;
}
