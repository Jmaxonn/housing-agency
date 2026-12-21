import { useState } from 'react';
import type { Fields, RecordRow, Registry } from '../api';
import { compareEdits, display, initialValues, label } from '../registry';
import { Modal } from './Common';

export function Review({ registry, original, draft, current, apply, close }: {
  registry: Registry; original: RecordRow; draft: Fields; current: RecordRow;
  apply: (values: Fields) => void; close: () => void;
}) {
  const [choices, choose] = useState<Fields>({});
  const server = initialValues(registry, current);
  const { merged, changes, conflicts } = compareEdits(initialValues(registry, original), draft, server);
  const ready = conflicts.every(key => choices[key]);
  function accept() {
    for (const key of conflicts) if (choices[key] === 'server') merged[key] = server[key];
    apply(merged);
  }
  return <Modal title="Изменения в карточке" close={close}>
    <p>{conflicts.length ? 'Выберите, какие значения оставить. Остальные правки объединятся автоматически.'
      : 'Ваши правки сохранятся в форме. В неё также попадут свежие данные с сервера.'}</p>
    {!changes.length && <p>Поля совпадают или изменились сведения в связанных карточках.</p>}
    {changes.map(key => <fieldset className="difference" key={key}>
      <legend>{label(registry, key)}</legend>
      {conflicts.includes(key) ? ['server', 'draft'].map(source =>
        <label key={source}>
          <input type="radio" name={key} checked={choices[key] === source}
            onChange={() => choose({ ...choices, [key]: source })}/>
          <span>{source === 'server' ? 'На сервере' : 'У вас'}<strong>{source === 'server'
            ? display(current, key) : (key === 'home' || key === 'client' || key === 'owner') ? '№ ' + draft[key] : draft[key] || '—'}</strong></span>
        </label>) : <strong>{display(current, key)}</strong>}
    </fieldset>)}
    <div className="formActions">
      <button onClick={close}>Назад</button>
      <button className="primary" disabled={!ready} onClick={accept}>Применить к форме</button>
    </div>
  </Modal>;
}
