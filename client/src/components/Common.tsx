import { useEffect, useRef, type ReactNode } from 'react';
import { AlertCircle, ChevronDown, X } from 'lucide-react';

export function Notice({ children, retry }: { children: ReactNode; retry?: () => void }) {
  return <div className="notice" role="alert"><AlertCircle size={18}/><span>{children}</span>
    {retry && <button onClick={retry} type="button">Повторить</button>}</div>;
}

export function Select({ label, value, options, placeholder, onChange, id, invalid }: {
  label: string; value: string; options: { name: string }[]; placeholder: string;
  onChange: (value: string) => void; id?: string; invalid?: boolean;
}) {
  return <div className="select">
    <select aria-label={label} id={id} aria-invalid={invalid} value={value}
      aria-describedby={invalid && id ? id + '-error' : undefined}
      onChange={event => onChange(event.target.value)}>
      <option value="">{placeholder}</option>
      {options.map(o => <option key={o.name}>{o.name}</option>)}
    </select>
    <ChevronDown size={16}/>
  </div>;
}

export function Modal({ title, children, close, drawer = false }: {
  title: string; children: ReactNode; close: () => void; drawer?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className={drawer ? 'drawer' : 'confirm'} aria-label={title}
    onCancel={e => { e.preventDefault(); close(); }}
    onClick={e => {
      if (e.target !== e.currentTarget) return;
      const r = e.currentTarget.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
    }}>
    <div className="modalHeader"><h2>{title}</h2><button className="iconBtn" type="button" onClick={close} aria-label="Закрыть"><X/></button></div>
    {children}
  </dialog>;
}

export function Confirm({ title, message, action, confirm, cancel, busy, danger = false }: {
  title: string; message: string; action: string; confirm: () => void; cancel: () => void;
  busy?: boolean; danger?: boolean;
}) {
  return <Modal title={title} close={cancel}>
    <p>{message}</p>
    <div className="formActions">
      <button onClick={cancel} disabled={busy}>Отмена</button>
      <button className={danger ? 'danger' : 'primary'} onClick={confirm} disabled={busy}>{action}</button>
    </div>
  </Modal>;
}
