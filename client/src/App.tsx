import { useEffect, useState } from 'react';
import { ArrowRightLeft, Building2, ChartNoAxesCombined, CheckCircle2, Database, LogOut, Menu, UserRound, Users, X } from 'lucide-react';
import { api, message, type Employee, type Fields, type Section } from './api';
import { Login } from './components/Login';
import { useWorkspace } from './useWorkspace';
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
  const [employee, setEmployee] = useState<Employee | null>();
  const [warning, warn] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [logoutError, showLogoutError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api.session(controller.signal).then(result => {
      if (!controller.signal.aborted) setEmployee(result.login === null ? null : result);
    }).catch(e => {
      if (!controller.signal.aborted) { warn(message(e)); setEmployee(null); }
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!employee) return;
    function expire() {
      warn('Сеанс завершён. Войдите снова.');
      setEmployee(null);
    }
    const timer = setTimeout(expire, Math.max(0, employee.expiresAt - Date.now()));
    window.addEventListener('agency:expired', expire);
    const channel = new BroadcastChannel('agency-session');
    channel.onmessage = expire;
    return () => {
      clearTimeout(timer);
      window.removeEventListener('agency:expired', expire);
      channel.close();
    };
  }, [employee]);
  async function logout() {
    if (leaving) return;
    setLeaving(true);
    try {
      await api.logout();
      warn('');
      setEmployee(null);
      const channel = new BroadcastChannel('agency-session');
      channel.postMessage('logout');
      channel.close();
    } catch (e) { showLogoutError(message(e)); }
    finally { setLeaving(false); }
  }
  if (employee === undefined) return <div className="loginPage" role="status">Проверка входа…</div>;
  if (!employee) return <Login warning={warning} enter={user => {
    warn(''); showLogoutError(''); setEmployee(user);
  }}/>;
  return <Workspace login={employee.login} logout={logout} leaving={leaving} logoutError={logoutError}/>;
}

function Workspace({ login, logout, leaving, logoutError }: {
  login: string; logout: () => void; leaving: boolean; logoutError: string;
}) {
  const [section, setSection] = useState<Section>('properties');
  const [initial, setInitial] = useState<Fields>({});
  const [view, resetView] = useState(0);
  const [menu, toggle] = useState(false);
  const { workspace, error, revision, refresh: sync } = useWorkspace();
  const { summary, dictionaries, demoAllowed } = workspace ?? {};
  const [demoError, fail] = useState('');
  const [notice, notify] = useState('');
  const [confirm, ask] = useState(false);
  const [busy, wait] = useState(false);

  function go(target: Section, filters: Fields = {}) {
    setSection(target);
    setInitial(filters);
    resetView(v => v + 1);
    toggle(false);
    window.scrollTo(0, 0);
  }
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

  function refresh(text: string) { notify(text); sync(); }
  async function apply() {
    if (busy) return;
    wait(true);
    fail('');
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
      <div className="sideTools">
        {demoAllowed && empty && <button onClick={() => { toggle(false); ask(true); }}><Database size={18}/>Учебные данные</button>}
        <div className="employee"><UserRound size={18}/><strong title={login}>{login}</strong>
          <button onClick={logout} disabled={leaving} aria-label="Выйти" title="Выйти"><LogOut size={18}/>Выйти</button>
        </div>
        {logoutError && <p role="alert">{logoutError}</p>}
      </div>
    </aside>
    <main>
      {error && <Notice retry={sync}>{error}{workspace && ' Данные могут устареть.'}</Notice>}
      {demoError && <Notice>{demoError}</Notice>}
      {section === 'reports' ? <Reports revision={revision} related={filters => go('operations', filters)}/> : dictionaries && summary ?
        <Register key={view} revision={revision} registry={section} summary={summary} dictionaries={dictionaries}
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
