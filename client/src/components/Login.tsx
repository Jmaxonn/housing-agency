import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, LockKeyhole, UserRound } from 'lucide-react';
import { api, message, type Employee } from '../api';
import './login.css';

export function Login({ warning, enter }: { warning: string; enter: (employee: Employee) => void }) {
  const [visible, reveal] = useState(false);
  const [error, fail] = useState(warning);
  const [busy, wait] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    wait(true);
    fail('');
    try {
      enter(await api.login(String(data.get('login')).trim(), String(data.get('password'))));
    } catch (e) { fail(message(e)); }
    finally { wait(false); }
  }
  return <main className="loginPage">
    <div className="loginWrap">
      <div className="loginBrand"><img src="/mark.svg" alt=""/>Жилищное агентство</div>
      <form className="loginCard" onSubmit={submit} aria-labelledby="loginTitle">
        <h1 id="loginTitle">Вход для сотрудников</h1>
        <label htmlFor="login">Логин</label>
        <div className="loginInput">
          <UserRound size={19} aria-hidden="true"/>
          <input id="login" name="login" autoComplete="username" autoCapitalize="none" spellCheck={false}
            placeholder="Введите логин" maxLength={40} required/>
        </div>
        <label htmlFor="password">Пароль</label>
        <div className="loginInput">
          <LockKeyhole size={19} aria-hidden="true"/>
          <input id="password" name="password" type={visible ? 'text' : 'password'} autoComplete="current-password"
            placeholder="Введите пароль" maxLength={256} required/>
          <button type="button" className="iconBtn" aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
            onClick={() => reveal(!visible)}>{visible ? <EyeOff/> : <Eye/>}</button>
        </div>
        {error && <p role="alert" className="error">{error}</p>}
        <button className="primary" type="submit" disabled={busy}>{busy ? 'Вход…' : 'Войти'}<ArrowRight size={18}/></button>
      </form>
    </div>
  </main>;
}
