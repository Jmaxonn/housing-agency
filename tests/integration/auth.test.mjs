import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openAgency } from 'housing-agency';
import { createApp } from '../../server/src/app.mjs';
import { openEmployees } from '../../server/src/employees.mjs';
import { testEmployee } from '../helpers/employee.mjs';

async function setup(t) {
  const { employees, credentials } = await testEmployee(t);
  const db = openAgency(':memory:');
  const server = createApp(db, employees).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });
  const base = `http://127.0.0.1:${server.address().port}/api/`;
  const request = (path, cookie = '', data, headers) => fetch(base + path, {
    method: data ? 'POST' : 'GET', body: data && JSON.stringify(data),
    headers: { 'Content-Type': 'application/json', Cookie: cookie, ...headers },
  });
  return { request, employees, credentials };
}

test('Без входа нельзя получить данные, изменить реестр или зарегистрироваться', async t => {
  const { request, credentials } = await setup(t);
  for (const path of ['properties', 'clients/1', 'operations', 'workspace', 'overview', 'reports',
    'dictionaries', 'revision', 'properties/1/rental', 'employees']) {
    assert.equal((await request(path, 'agency=fake')).status, 401, path);
  }
  for (const path of ['demo', 'clients', 'auth/register']) {
    assert.equal((await request(path, '', { confirm: 'demo' })).status, 401);
  }
  assert.deepEqual(await (await request('auth/session')).json(), { login: null });
  assert.equal((await request('auth/login', '', credentials, { Origin: 'https://other.invalid' })).status, 403);
  assert.equal((await request('auth/login', '', credentials, { 'Content-Type': 'text/plain' })).status, 400);
});

test('Личный вход, смена сеанса, выход и отзыв доступа на всех устройствах', async t => {
  const { employees, request, credentials } = await setup(t);
  async function enter(data, old = '') {
    const response = await request('auth/login', old, data);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(Object.keys(body).sort(), ['expiresAt', 'login']);
    assert.equal(body.login, credentials.login);
    assert.ok(body.expiresAt > Date.now());
    const header = response.headers.get('set-cookie');
    assert.match(header, /HttpOnly/);
    assert.match(header, /SameSite=Strict/);
    return header.split(';')[0];
  }
  const first = await enter({ ...credentials, login: ' TEST.staff ' });
  const second = await enter(credentials, first);
  const other = await enter(credentials);
  assert.notEqual(first, second);
  assert.equal((await request('clients', first)).status, 401);
  assert.equal((await request('clients', second)).status, 200);
  assert.equal((await request('auth/logout', second, {})).status, 204);
  assert.equal((await request('clients', second)).status, 401);
  assert.equal((await request('clients', other)).status, 200);
  const replacement = await employees.manage('reset', credentials.login);
  assert.equal((await request('clients', other)).status, 401);
  assert.equal((await request('auth/login', '', credentials)).status, 401);
  const fresh = await enter(replacement);
  await employees.manage('disable', credentials.login);
  assert.equal((await request('clients', fresh)).status, 401);
  assert.equal((await request('auth/login', '', replacement)).status, 401);
});

test('Ошибки входа не раскрывают существование сотрудника, повторные попытки ограничены', async t => {
  const { request, credentials } = await setup(t);
  const wrong = { ...credentials, password: 'wrong' };
  const missing = await request('auth/login', '', { ...wrong, login: 'unknown' });
  const expected = await missing.json();
  assert.equal(missing.status, 401);
  for (let i = 0; i < 6; i++) {
    const response = await request('auth/login', '', wrong);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), expected);
    assert.equal(response.headers.get('set-cookie'), null);
  }
  const response = await request('auth/login', '', wrong);
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get('retry-after')) > 0);
});

test('Сотрудники сохраняются после перезапуска, открытый пароль в файле отсутствует', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agency-account-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'app.sqlite3');
  const store = openEmployees(file);
  const employee = await store.manage('add', 'Мельник');
  assert.equal(employee.login, 'мельник');
  await assert.rejects(store.manage('add', 'мельник'), /уже есть/);
  store.close();
  assert.equal(readFileSync(file + '.employees.sqlite3').includes(employee.password), false);
  const reopened = openEmployees(file);
  try { assert.ok(await reopened.verify(employee.login, employee.password)); }
  finally { reopened.close(); }
});
