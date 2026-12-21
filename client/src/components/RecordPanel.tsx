import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Pencil, Trash2 } from 'lucide-react';
import { api, ApiError, message, type Dictionaries, type Fields, type RecordRow, type Registry } from '../api';
import { config, display, initialValues, label, options, validate } from '../registry';
import { Confirm, Modal, Notice, Select } from './Common';
import { Lookup } from './Lookup';

const suffix: Fields = { price: '₽', area: 'м²', total: '₽' };
const hints: Fields = { address: 'Улица, дом, квартира', phone: '+7 (___) ___-__-__', name: 'Фамилия Имя Отчество',
  email: 'name@example.ru', area: '0,00', price: '0,00', total: '0,00' };

export function RecordPanel({ registry, row, dictionaries, filters, close, saved, related }: {
  registry: Registry; row?: RecordRow; dictionaries: Dictionaries; filters: Fields;
  close: () => void; saved: (msg: string) => void; related: (id: number) => void;
}) {
  const settings = config[registry];
  const [editing, edit] = useState(!row);
  const [values, set] = useState(() => initialValues(registry, row, filters));
  const [errors, setErrors] = useState<Fields>({});
  const [error, fail] = useState('');
  const [busy, wait] = useState(false);
  const [confirm, ask] = useState<'delete' | 'discard'>();
  const [dirty, change] = useState(false);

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
    if (busy) return;
    const problems = validate(values);
    setErrors(problems);
    fail('');
    if (Object.keys(problems).length) {
      document.getElementById(Object.keys(problems)[0])?.focus();
      return;
    }
    wait(true);
    try {
      await api.save(registry, values, row);
      saved(row ? 'Изменения сохранены' : 'Запись добавлена');
    } catch (e) {
      if (e instanceof ApiError && e.field && Object.hasOwn(values, e.field)) {
        setErrors({ [e.field]: e.message });
        document.getElementById(e.field)?.focus();
      } else fail(message(e));
    } finally { wait(false); }
  }
  async function remove() {
    if (!row || busy) return;
    wait(true);
    try {
      await api.remove(registry, row);
      saved('Запись удалена');
    } catch (e) { fail(message(e)); }
    finally { wait(false); ask(undefined); }
  }
  function control(key: string) {
    const value = values[key];
    const update = (v: string) => {
      change(true);
      set({ ...values, [key]: v });
      setErrors({ ...errors, [key]: '' });
      fail('');
    };
    const invalid = !!errors[key];
    if (key === 'kind' || key === 'status') return <Select id={key} label={label(registry, key)}
      value={value} onChange={update} options={options(registry, key, dictionaries)} placeholder="Выберите" invalid={invalid}/>;
    if (key === 'home' || key === 'client') return <Lookup field={key} value={value} set={update} invalid={invalid}/>;
    return <div className="textInput"><input id={key} type={key === 'date' ? 'date' : key === 'phone' ? 'tel' : 'text'}
      aria-invalid={invalid} value={value} onChange={e => update(e.target.value)} placeholder={hints[key]}
      inputMode={suffix[key] ? 'decimal' : key === 'email' ? 'email' : 'text'}/>
      {suffix[key] && <span>{suffix[key]}</span>}</div>;
  }
  return <>
    <Modal title={!row ? settings.create : editing ? 'Изменение записи' : settings.item + ' № ' + row.id} close={leave} drawer>
      {editing ? <form noValidate onSubmit={submit}>
        <fieldset disabled={busy}>
          {settings.fields.map(key => <div key={key} className="field">
            <label htmlFor={key}>{label(registry, key)}{key !== 'email' && <b> *</b>}</label>
            {control(key)}
            {errors[key] && <small className="error" role="alert">{errors[key]}</small>}
          </div>)}
        </fieldset>
        {error && <Notice>{error}</Notice>}
        <div className="formActions">
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Сохранение…' : 'Сохранить'}</button>
          <button type="button" disabled={busy} onClick={leave}>Отмена</button>
        </div>
      </form> : row && <>
        <dl>{settings.fields.map(key => <div key={key}>
          <dt>{label(registry, key)}</dt><dd>{display(row, key)}</dd>
        </div>)}</dl>
        {registry !== 'operations' && <button className="linkButton" onClick={() => related(row.id)}>
          Связанные операции <ArrowRight size={17}/></button>}
        {error && <Notice>{error}</Notice>}
        <div className="formActions">
          <button className="primary" onClick={() => { edit(true); fail(''); }}><Pencil size={16}/>Изменить</button>
          <button className="remove" onClick={() => ask('delete')}><Trash2 size={16}/>Удалить</button>
          <button className="quiet" onClick={leave}>Назад</button>
        </div>
      </>}
    </Modal>
    {confirm === 'delete' && <Confirm title="Удалить запись?" message={settings.item + ' № ' + row?.id + '. После удаления восстановить запись можно только из копии.'}
      action="Удалить" danger busy={busy} confirm={remove} cancel={() => { if (!busy) ask(undefined); }}/>}
    {confirm === 'discard' && <Confirm title="Отменить изменения?" message="Введённые данные не сохранятся."
      action="Выйти без сохранения" danger confirm={close} cancel={() => ask(undefined)}/>}
  </>;
}
