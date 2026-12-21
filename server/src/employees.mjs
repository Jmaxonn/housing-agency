import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const params = { N: 2 ** 17, r: 8, p: 1, maxmem: 160 * 1024 * 1024 };
const dummy = randomBytes(16);

export function databasePath(demo = false) {
  const file = demo ? 'demo.sqlite3' : 'housing-agency.sqlite3';
  return resolve((!demo && process.env.DB_PATH) || fileURLToPath(new URL('../../data/' + file, import.meta.url)));
}

export function normalizeLogin(value) {
  if (typeof value !== 'string') return '';
  const login = value.trim().normalize('NFC').toLowerCase();
  return /^[a-zа-яё0-9][a-zа-яё0-9._-]{1,39}$/u.test(login) ? login : '';
}

// Учётные записи не входят в импорт, отчёты и снимки реестров.
export function openEmployees(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file === ':memory:' ? file : file + '.employees.sqlite3', { timeout: 5000 });
  db.exec(`CREATE TABLE IF NOT EXISTS employees (
    login TEXT PRIMARY KEY, salt BLOB NOT NULL, password_hash BLOB NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1))
  ) STRICT`);
  const find = db.prepare('SELECT salt, password_hash FROM employees WHERE login=? AND enabled=1');
  const current = db.prepare('SELECT 1 FROM employees WHERE login=? AND enabled=1 AND salt=?');
  return {
    close: () => db.close(),
    empty: () => !db.prepare('SELECT 1 FROM employees LIMIT 1').get(),
    active: ({ login, salt }) => Boolean(current.get(login, salt)),
    async verify(login, password) {
      const record = find.get(login);
      const hash = await derive(password, record?.salt ?? dummy, 64, params);
      if (!record || !timingSafeEqual(hash, record.password_hash) || !current.get(login, record.salt)) return null;
      return { login, salt: record.salt };
    },
    async manage(action, value) {
      const login = normalizeLogin(value);
      if (!login) throw Error('Логин должен содержать от 2 до 40 букв, цифр, точек, дефисов или подчёркиваний и начинаться с буквы или цифры.');
      if (action === 'disable') {
        if (!db.prepare('UPDATE employees SET enabled=0 WHERE login=?').run(login).changes) throw Error('Сотрудник не найден.');
        return { login };
      }
      if (!['add', 'reset'].includes(action)) throw Error('Доступные команды — add, reset, disable.');
      const password = randomBytes(15).toString('base64url');
      const salt = randomBytes(16);
      const hash = await derive(password, salt, 64, params);
      if (action === 'add') {
        const added = db.prepare('INSERT INTO employees (login,salt,password_hash) VALUES (?,?,?) ON CONFLICT(login) DO NOTHING');
        if (!added.run(login, salt, hash).changes) throw Error('Такой логин уже есть. Для смены пароля используйте reset.');
      } else {
        const reset = db.prepare('UPDATE employees SET salt=?, password_hash=?, enabled=1 WHERE login=?');
        if (!reset.run(salt, hash, login).changes) throw Error('Сотрудник не найден.');
      }
      return { login, password };
    },
  };
}
