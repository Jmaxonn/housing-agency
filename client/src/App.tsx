import { useEffect, useState } from 'react';
import { ArrowRightLeft, Building2, ChartNoAxesCombined, CheckCircle2, Database, Menu, Users, X } from 'lucide-react';
import { api, message, type Dictionaries, type Fields, type Section, type Summary } from './api';
import { config } from './registry';
import { Confirm, Notice } from './components/Common';
import { Register } from './components/Register';
import { Reports } from './components/Reports';
import { Skyline } from './components/Illustrations';

const nav = [
  ['properties', Building2, config.properties.title],
  ['clients', Users, config.clients.title],
  ['operations', ArrowRightLeft, config.operations.title],
  ['reports', ChartNoAxesCombined, 'Отчёты'],
] as const;

export function App() {
  const [section, setSection] = useState<Section>('properties');
  const [initial, setInitial] = useState<Fields>({});
  const [view, resetView] = useState(0);
  const [menu, toggle] = useState(false);
  const [summary, show] = useState<Summary>();
  const [dictionaries, setDictionaries] = useState<Dictionaries>();
  const [error, fail] = useState('');
  const [notice, notify] = useState('');
  const [reload, retry] = useState(0);
  const [confirm, ask] = useState(false);
  const [demoAllowed, allowDemo] = useState(false);
  const [offline, setOffline] = useState(false);
  const [busy, wait] = useState(false);

  useEffect(() => {
    let disposed = false;
    let pending = false;
    let version = '';
    async function check() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const next = await api.revision();
        if (disposed) return;
        setOffline(false);
        allowDemo(next.demoAllowed);
        if (version !== next.version) {
          version = next.version;
          retry(v => v + 1);
        }
      } catch {
        version = '';
        if (!disposed) setOffline(true);
      } finally { pending = false; }
    }
    void check();
    const timer = setInterval(check, 3000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    return () => {
      disposed = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
    };
  }, []);

  function go(target: Section, filters: Fields = {}) {
    setSection(target);
    setInitial(filters);
    resetView(v => v + 1);
    toggle(false);
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    let ignore = false;
    fail('');
    Promise.all([api.summary(), api.dictionaries()]).then(([stats, options]) => {
      if (ignore) return;
      show(stats);
      setDictionaries(options);
    }).catch(e => { if (!ignore) fail(message(e)); });
    return () => { ignore = true; };
  }, [reload]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(''), 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!menu) return;
    const dismiss = (e: KeyboardEvent) => { if (e.key === 'Escape') toggle(false); };
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, [menu]);

  function refresh(text: string) { notify(text); retry(v => v + 1); }
  async function apply() {
    if (busy) return;
    wait(true);
    try {
      await api.demo();
      go('properties');
      refresh('Учебные данные загружены');
    } catch (e) { fail(message(e)); }
    finally { wait(false); ask(false); }
  }
  const empty = summary && !summary.properties.total && !summary.clients.total && !summary.operations.total;
  return <div className="workspace">
    <div className="mobileBar"><img src="/mark.svg" alt=""/>Жилищное агентство
      <button onClick={() => toggle(true)} aria-label="Открыть меню"><Menu/></button></div>
    {menu && <div className="menuShade" onClick={() => toggle(false)}/>}
    <aside className={menu ? 'open' : ''}>
      <div className="brand"><img src="/mark.svg" alt=""/><strong>Жилищное<br/>агентство</strong>
        <button className="mobileClose" onClick={() => toggle(false)} aria-label="Закрыть меню"><X/></button></div>
      <div className="navTitle">Реестры</div>
      <nav aria-label="Разделы">{nav.map(([key, Icon, title]) =>
        <button key={key} aria-current={section === key ? 'page' : undefined} onClick={() => go(key)}>
          <Icon size={20}/>{title}
        </button>)}</nav>
      <div className="sideSpace"><Skyline/></div>
      {demoAllowed && empty && <div className="sideTools">
        <button onClick={() => { toggle(false); ask(true); }}><Database size={18}/>Учебные данные</button>
      </div>}
    </aside>
    <main>
      {offline && <Notice>Нет связи с сервером. Данные могут устареть. Пытаемся подключиться…</Notice>}
      {!offline && error && <Notice retry={() => retry(v => v + 1)}>{error}</Notice>}
      {section === 'reports' ? <Reports revision={reload} related={filters => go('operations', filters)}/> : dictionaries && summary ?
        <Register key={view} revision={reload} registry={section} summary={summary} dictionaries={dictionaries}
          initial={initial} refresh={refresh} related={filters => go('operations', filters)}/> :
        !error && <p role="status">Загрузка реестров…</p>}
    </main>
    {notice && <div className="toast" role="status"><CheckCircle2 size={19}/>{notice}
      <button aria-label="Закрыть уведомление" onClick={() => notify('')}><X size={16}/></button></div>}
    {confirm && <Confirm title="Загрузить учебные данные?"
      message="В пустую базу будут добавлены 7 объектов, 6 клиентов и 6 операций из прототипа."
      action="Загрузить" busy={busy} confirm={apply} cancel={() => { if (!busy) ask(false); }}/>}
  </div>;
}
