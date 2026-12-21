import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Pencil, Trash2 } from 'lucide-react';
import { api, ApiError, message, type Dictionaries, type Fields, type RecordRow, type Registry } from '../api';
import { config, display, formFields, formatDay, initialValues, label, needsApartment, options, validate } from '../registry';
import { Confirm, Modal, Notice, Select } from './Common';
import { Lookup } from './Lookup';
import { useDeal } from '../useDeal';
import { Review } from './Review';

const suffix: Fields = { price: '₽', area: 'м²', total: '₽' };
const hints: Fields = { address: 'Улица, дом, корпус', apartment: 'Например, 12', phone: '+7 (___) ___-__-__', name: 'Фамилия Имя Отчество',
  email: 'name@example.ru', area: '0,00', price: '0,00', total: '0,00' };

export function RecordPanel({ registry, initial, dictionaries, filters, close, saved, related, revision }: {
  registry: Registry; initial?: RecordRow; dictionaries: Dictionaries; filters: Fields; revision: number;
  close: () => void; saved: (msg: string) => void; related: (id: number) => void;
}) {
  const settings = config[registry];
  const [row, setRow] = useState(initial);
  const [latest, setLatest] = useState<RecordRow>();
  const [missing, markMissing] = useState(false);
  const [review, compare] = useState(false);
  const [attempt, retry] = useState(0);
  const [readError, report] = useState('');
  const [editing, edit] = useState(!row);
  const [values, set] = useState(() => initialValues(registry, row, filters));
  const [errors, setErrors] = useState<Fields>({});
  const [error, fail] = useState('');
  const [busy, wait] = useState(false);
  const [confirm, ask] = useState<'delete' | 'discard'>();
  const [baseline, setBaseline] = useState(values);
  const operation = registry === 'operations';
  const rent = operation && values.kind === 'Аренда';
  const deal = useDeal(operation && editing, values, row, revision);
  const fields = [...formFields(registry)];
  if (deal.manual) fields.splice(fields.indexOf('client'), 0, 'owner');
  const details = registry === 'properties' ? ['address', 'owner', 'kind', 'area', 'price', 'purpose', 'listingStatus']
    : operation ? ['kind', 'home', 'owner', 'client', 'date', ...(row?.kind === 'Аренда' ? ['endDate'] : []), 'status', 'total']
    : settings.fields;
  const dirty = Object.keys(values).some(key => values[key] !== baseline[key]);

  useEffect(() => {
    if (!row || missing) return;
    const controller = new AbortController();
    const { signal } = controller;
    api.get(registry, row.id, signal).then(current => {
      if (signal.aborted) return;
      report('');
      setLatest(current.etag !== row.etag ? current : undefined);
      if (current.etag !== row.etag) ask(value => value === 'delete' ? undefined : value);
      if (current.etag === row.etag) compare(false);
    }).catch(e => {
      if (signal.aborted) return;
      if (e instanceof ApiError && e.code === 'NOT_FOUND') markMissing(true);
      else report(message(e));
    });
    return () => controller.abort();
  }, [registry, row, revision, attempt, missing]);

  function applyCurrent(next: Fields) {
    if (!latest) return;
    setBaseline(initialValues(registry, latest));
    set(next);
    setRow(latest);
    setLatest(undefined);
    compare(false);
    setErrors({});
    fail('');
  }
  function handleError(e: unknown) {
    if (e instanceof ApiError && e.code === 'NOT_FOUND') markMissing(true);
    else if (e instanceof ApiError && e.code === 'STALE_RECORD') retry(v => v + 1);
    else fail(message(e));
  }

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function leave() {
    if (busy) return;
    if (dirty) ask('discard');
    else close();
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || missing) return;
    if (latest) { compare(true); return; }
    if (deal.conflict || deal.checking) return;
    const problems = validate(values);
    if (deal.manual && !deal.owner && values.status !== 'Отменена') problems.owner = 'Укажите владельца на дату сделки';
    if (operation && (!deal.manual || values.status === 'Отменена')) delete problems.owner;
    if (operation && deal.owner && String(deal.owner) === values.client) problems.client = 'Выберите другого участника сделки.';
    if (registry === 'properties' && row?.saleStatus === 'Продан') delete problems.owner;
    setErrors(problems);
    fail('');
    if (Object.keys(problems).length) {
      document.getElementById(Object.keys(problems)[0])?.focus();
      return;
    }
    wait(true);
    try {
      const payload = { ...values };
      if (operation) {
        if (deal.owner) payload.owner = String(deal.owner);
        else delete payload.owner;
      }
      if (!rent) delete payload.endDate;
      await api.save(registry, payload, row);
      saved(row ? 'Изменения сохранены' : 'Запись добавлена');
    } catch (e) {
      if (e instanceof ApiError && e.field && Object.hasOwn(values, e.field)) {
        setErrors({ [e.field]: e.message });
        document.getElementById(e.field)?.focus();
      } else handleError(e);
    } finally { wait(false); }
  }
  async function remove() {
    if (!row || busy || missing || latest) return;
    wait(true);
    try {
      await api.remove(registry, row);
      saved('Запись удалена');
    } catch (e) { handleError(e); }
    finally { wait(false); ask(undefined); }
  }
  function control(key: string) {
    const value = values[key] ?? '';
    const update = (v: string, selected?: RecordRow) => {
      const next = { ...values, [key]: v };
      if (registry === 'properties' && key === 'kind' && !needsApartment(v)) next.apartment = '';
      if (operation && key === 'kind' && v !== values.kind) {
        next.home = '';
        next.client = '';
        delete next.owner;
        if (v !== 'Аренда') next.endDate = '';
      }
      if (operation && key === 'home' && selected?.purpose && !values.kind) next.kind = selected.purpose;
      set(next);
      setErrors({ ...errors, [key]: '', ...(['kind', 'status', 'home', 'date'].includes(key) && { endDate: '', home: '', client: '' }) });
      fail('');
    };
    const invalid = !!errors[key];
    if (key === 'kind' || key === 'status') return <Select id={key} label={label(registry, key)}
      value={value} onChange={update} options={options(registry, key, dictionaries)} placeholder="Выберите" invalid={invalid}/>;
    if (key === 'owner' && row?.saleStatus === 'Продан') return <p>{display(row, 'owner')}</p>;
    if (key === 'home' || key === 'client' || key === 'owner') return <Lookup
      caption={label(registry, key, values.kind)} exclude={key === 'client' ? deal.owner : undefined} field={key} value={value} set={update} invalid={invalid} revision={revision}
      purpose={operation ? values.kind : undefined} original={row}/>;
    return <div className="textInput"><input id={key} min={key === 'endDate' ? values.date : undefined}
      type={key === 'date' || key === 'endDate' ? 'date' : key === 'phone' ? 'tel' : 'text'}
      aria-invalid={invalid} value={value} onChange={e => update(e.target.value)} placeholder={hints[key]}
      aria-describedby={invalid ? key + '-error' : undefined}
      inputMode={key === 'apartment' ? 'numeric' : suffix[key] ? 'decimal' : key === 'email' ? 'email' : 'text'}/>
      {suffix[key] && <span>{suffix[key]}</span>}</div>;
  }
  return <>
    <Modal title={!row ? settings.create : editing ? 'Изменение записи' : settings.item + ' № ' + row.id} close={leave} drawer>
      {missing ? <Notice>Запись уже удалена другим сотрудником. Сохранить изменения нельзя.</Notice>
        : readError ? <Notice retry={() => retry(v => v + 1)}>{readError}</Notice>
        : latest && <div className="updateCard" role="status">Другой сотрудник изменил карточку.
          <button type="button" disabled={busy} onClick={() => editing ? compare(true) : applyCurrent(initialValues(registry, latest))}>
            {editing ? 'Сравнить изменения' : 'Обновить карточку'}</button>
        </div>}
      {editing ? <form noValidate onSubmit={submit}>
        <fieldset disabled={busy} className={rent ? 'rentalForm' : undefined}>
          {fields.filter(key => (key !== 'apartment' || needsApartment(values.kind)) &&
            (key !== 'endDate' || rent)).map(key => <div key={key} className={'field field-' + key}>
            <label htmlFor={key}>{label(registry, key, values.kind)}{key !== 'email' &&
              !(['endDate', 'owner'].includes(key) && values.status === 'Отменена') && !(key === 'owner' && row?.saleStatus === 'Продан') && <b> *</b>}</label>
            {control(key)}
            {key === 'home' && values.home && !deal.manual && <div className="ownerHint">{label(registry, 'owner', values.kind)} · {deal.ownerName ||
              (deal.saleConflict ? 'Проверьте повторные продажи объекта' : 'Укажите владельца в карточке недвижимости')}</div>}
            {key === 'owner' && registry === 'properties' && row?.saleStatus !== 'Продан' &&
              <small className="dateHint">Продавец — продажа, арендодатель — аренда.</small>}
            {key === 'owner' && deal.manual && <small className="dateHint">Владелец на дату сделки</small>}
            {key === 'endDate' && <small className="dateHint">Включительно</small>}
            {key === 'endDate' && deal.conflict && <small className="error" role="alert">{deal.conflict}</small>}
            {errors[key] && <small className="error" role="alert" id={key + '-error'}>{errors[key]}</small>}
          </div>)}
        </fieldset>
        {error && <Notice>{error}</Notice>}
        <div className="formActions">
          <button type="submit" className="primary" disabled={busy || missing || (!latest && (deal.checking || !!deal.conflict))}>{busy ? 'Сохранение…' : latest ? 'Сравнить' : 'Сохранить'}</button>
          <button type="button" disabled={busy} onClick={leave}>Отмена</button>
        </div>
      </form> : row && <>
        {row.saleConflict && <Notice>В журнале несколько продаж этого объекта. Проверьте связанные операции и отмените ошибочную запись.</Notice>}
        <dl>{details.map(key => <div key={key}>
          <dt>{label(registry, key, row.kind)}</dt><dd>{display(row, key)}
            {key === 'listingStatus' && row.occupiedThrough && ' по ' + formatDay(row.occupiedThrough)}</dd>
        </div>)}</dl>
        {!missing && registry !== 'operations' && <button className="linkButton" onClick={() => related(row.id)}>
          Связанные операции <ArrowRight size={17}/></button>}
        {error && <Notice>{error}</Notice>}
        <div className="formActions">
          <button className="primary" disabled={missing || !!latest} onClick={() => { edit(true); fail(''); }}><Pencil size={16}/>Изменить</button>
          <button className="remove" disabled={missing || !!latest} onClick={() => ask('delete')}><Trash2 size={16}/>Удалить</button>
          <button className="quiet" onClick={leave}>Назад</button>
        </div>
      </>}
    </Modal>
    {review && latest && row && !missing && <Review key={latest.etag} registry={registry} original={row}
      draft={values} current={latest} apply={applyCurrent} close={() => compare(false)}/>}
    {confirm === 'delete' && !missing && !latest && <Confirm title="Удалить запись?" message={settings.item + ' № ' + row?.id + '. Отменить удаление нельзя.'}
      action="Удалить" danger busy={busy} confirm={remove} cancel={() => { if (!busy) ask(undefined); }}/>}
    {confirm === 'discard' && <Confirm title="Отменить изменения?" message="Введённые данные не сохранятся."
      action="Выйти без сохранения" danger confirm={close} cancel={() => ask(undefined)}/>}
  </>;
}
