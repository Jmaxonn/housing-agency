import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { normalizeLogin } from '../employees.mjs';
import { fail } from './errors.mjs';

const lifetime = 8 * 60 * 60 * 1000;
const minute = 60_000;

export function employeeAccess(employees, secure) {
  const router = Router();
  const sessions = new Map();
  const attempts = new Map();
  let running = 0;
  const options = { path: '/', httpOnly: true, sameSite: 'strict', secure };
  // Cookies разделяются по имени хоста, но не по порту. Демо и рабочий сервер могут работать рядом.
  const name = req => secure ? '__Host-agency' : 'agency_' + req.socket.localPort;
  function token(req) {
    const prefix = name(req) + '=';
    return req.get('cookie')?.split(';').map(s => s.trim()).find(s => s.startsWith(prefix))?.slice(prefix.length);
  }
  function read(req) {
    const key = token(req);
    const session = sessions.get(key);
    if (!session) return;
    if (session.expiresAt <= Date.now() || !employees.active(session)) {
      sessions.delete(key);
      return;
    }
    return { login: session.login, expiresAt: session.expiresAt };
  }
  function blocked(res, seconds) {
    res.set('Retry-After', String(seconds));
    return fail(res, 429, 'LOGIN_LIMIT', 'Слишком много попыток. Повторите вход через минуту.');
  }
  router.get('/auth/session', (req, res) => res.json(read(req) ?? { login: null }));
  router.post('/auth/login', async (req, res) => {
    const login = normalizeLogin(req.body?.login);
    const password = req.body?.password;
    if (!req.is('application/json') || !login || typeof password !== 'string' || !password || password.length > 256) {
      return fail(res, 400, 'INVALID_DATA', 'Проверьте логин и пароль.');
    }
    const now = Date.now();
    for (const [key, entry] of attempts) if (now >= entry.until) attempts.delete(key);
    for (const [key, entry] of sessions) if (now >= entry.expiresAt) sessions.delete(key);
    const ip = req.socket.remoteAddress;
    const keys = [[ip, 30], [ip + '/' + login, 6]];
    if (running >= 2 || attempts.size >= 10000) return blocked(res, 60);
    for (const [key, limit] of keys) {
      const entry = attempts.get(key) ?? { count: 0, until: now + minute };
      if (entry.count >= limit) return blocked(res, Math.ceil((entry.until - now) / 1000));
      entry.count++;
      attempts.set(key, entry);
    }
    running++;
    let account;
    try { account = await employees.verify(login, password); }
    finally { running--; }
    if (!account) return fail(res, 401, 'INVALID_CREDENTIALS', 'Неверный логин или пароль.');
    attempts.delete(ip + '/' + login);
    sessions.delete(token(req));
    const id = randomBytes(32).toString('base64url');
    const expiresAt = Date.now() + lifetime;
    sessions.set(id, { ...account, expiresAt });
    res.cookie(name(req), id, { ...options, maxAge: lifetime });
    res.json({ login, expiresAt });
  });
  router.post('/auth/logout', (req, res) => {
    if (!req.is('application/json')) return fail(res, 415, 'INVALID_DATA', 'Передайте JSON.');
    sessions.delete(token(req));
    res.clearCookie(name(req), options);
    res.status(204).end();
  });
  router.use((req, res, next) => {
    if (!read(req)) return fail(res, 401, 'UNAUTHORIZED', 'Войдите под своей учётной записью.');
    next();
  });
  return router;
}
