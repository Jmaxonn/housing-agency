import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openAgency } from 'housing-agency';
import { createApp } from '../../server/src/app.mjs';
import { testEmployee, signIn } from '../helpers/employee.mjs';

const fixture = JSON.parse(readFileSync(new URL('../../examples/prototype.json', import.meta.url), 'utf8'));
const home = { address: ' ул. Чехова, 7 ', kind: 'Дом', area: '92,15', price: 5200000 };
const client = { name: ' Анна Петрова ', kind: 'Покупатель', phone: '+7 (999) 123-45-67' };
const sale = { home: 1, client: 1, kind: 'Продажа', date: '2028-02-29', total: '4950000.15' };

async function serve(t, { copy, file = ':memory:', readOnly = false } = {}) {
  const db = openAgency(file, { readOnly });
  if (copy) db.importSnapshot(copy);
  const { employees, credentials } = await testEmployee(t);
  const server = createApp(db, employees).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/api`;
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    await new Promise(resolve => server.close(resolve));
    db.close();
  }
  t.after(close);
  const cookie = await signIn(url, credentials);

  async function request(method, path, status, data, options = {}) {
    const response = await fetch(url + path, {
      method,
      body: data === undefined ? undefined : JSON.stringify(data),
      ...options,
      headers: { 'Content-Type': 'application/json', Cookie: cookie, ...options.headers },
      signal: AbortSignal.timeout(6000),
    });
    const text = await response.text();
    assert.equal(response.status, status, `${method} ${path} → ${text.slice(0, 250)}`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-powered-by'), null);
    if (status === 204) {
      assert.equal(text, '');
      return;
    }
    assert.match(response.headers.get('content-type'), /^application\/json/);
    const result = JSON.parse(text);
    if (status === 201) assert.equal(response.headers.get('location'), `/api${path}/${result.id}`);
    if (status >= 400) {
      assert.equal(typeof result.error.message, 'string');
      assert.ok(!text.includes('SELECT ') && !text.includes('node_modules') && !text.includes('stack'));
    }
    return result;
  }

  return { request, close, url, cookie };
}

test('HTTP — счётчики меняются после записи, примеры не заменяют заполненную базу', async t => {
  const { request } = await serve(t);
  assert.equal((await request('GET', '/overview', 200)).properties.total, 0);
  await request('POST', '/demo', 400, {});
  const seller = await request('POST', '/clients', 201, { ...client, kind: 'Продавец' });
  await request('POST', '/properties', 201, { ...home, owner: seller.id });
  assert.equal((await request('POST', '/demo', 409, { confirm: 'demo' })).error.code, 'NOT_EMPTY');
  await request('DELETE', '/properties/1', 204);
  await request('DELETE', '/clients/' + seller.id, 204);
  assert.deepEqual((await request('POST', '/demo', 200, { confirm: 'demo' })).counts, [7, 6, 6]);
  const stats = await request('GET', '/overview', 200);
  assert.deepEqual(stats.properties, { total: 7, apartment: 4, house: 2, room: 1 });
  assert.deepEqual(stats.operations, { total: 6, rent: 3, sale: 3, completed: 3 });
  await request('DELETE', '/operations/3', 204);
  assert.equal((await request('GET', '/overview', 200)).operations.completed, 2);
});

test('HTTP — нет выгрузки CSV и доступа к копиям базы', async t => {
  const { request, url } = await serve(t, { copy: fixture });
  await request('GET', '/backup', 404);
  await request('PUT', '/backup', 404, { confirm: 'replace', copy: fixture });
  await request('GET', '/reports/daily.csv?day=2026-12-11', 404);
  assert.equal((await fetch(url + '/../data/housing-agency.sqlite3')).status, 404);
});

test('HTTP — все дневные сводки от новых к старым, только завершённые операции', async t => {
  const { request } = await serve(t, { copy: fixture });
  assert.deepEqual(await request('GET', '/reports', 200), { items: [
    { date: '2026-12-11', kind: 'Продажа', count: 1, kopecks: '675000000' },
    { date: '2026-12-09', kind: 'Продажа', count: 1, kopecks: '610000000' },
    { date: '2026-11-12', kind: 'Аренда', count: 1, kopecks: '2500000' },
  ] });
  const extra = await request('POST', '/properties', 201, { ...home, owner: 3 });
  const done = { ...sale, home: extra.id, status: 'Завершена' };
  await request('POST', '/operations', 201, done);
  await request('POST', '/operations', 201, { ...done, home: 3, total: '12.30' });
  await request('POST', '/operations', 201, { ...done, home: 2, client: 2, endDate: '2028-03-15', kind: 'Аренда', total: '1000' });
  const { items } = await request('GET', '/reports', 200);
  assert.equal(items.length, 5);
  assert.deepEqual(items.slice(0, 2), [
    { date: sale.date, kind: 'Аренда', count: 1, kopecks: '100000' },
    { date: sale.date, kind: 'Продажа', count: 2, kopecks: '495001245' },
  ]);
});

test('HTTP — изменения видны второму сотруднику, устаревшие правки и удаление отклонены', async t => {
  const { request, url, cookie } = await serve(t);
  const version = async () => (await request('GET', '/revision', 200)).version;
  const before = await version();
  const seller = await request('POST', '/clients', 201, { ...client, kind: 'Продавец' });
  await request('POST', '/properties', 201, { ...home, owner: seller.id });
  const after = await version();
  assert.notEqual(after, before);
  const card = await fetch(url + '/properties/1', { headers: { Cookie: cookie } });
  const etag = card.headers.get('etag');
  assert.ok(etag);
  const property = await card.json();
  assert.equal(await version(), after);
  const headers = { 'Content-Type': 'application/json', 'If-Match': etag };
  await request('PUT', '/properties/1', 200, { ...property, price: 6000000 }, { headers });
  assert.notEqual(await version(), after);
  await request('PUT', '/properties/1', 412, property, { headers });
  await request('DELETE', '/properties/1', 412, undefined, { headers });
  assert.equal((await request('GET', '/properties/1', 200)).price, 6000000);
});

test('HTTP — доступность сервера и четыре справочника', async t => {
  const { request } = await serve(t);
  assert.deepEqual(await request('GET', '/health', 200), { status: 'ok' });
  const dictionaries = await request('GET', '/dictionaries', 200);
  assert.equal(dictionaries.propertyTypes.length, 3);
  assert.equal(dictionaries.clientTypes.length, 4);
  assert.equal(dictionaries.operationTypes.length, 2);
  assert.equal(dictionaries.operationStatuses.length, 3);
  assert.deepEqual(await request('GET', '/properties', 200), { items: [], total: 0, limit: 10, offset: 0 });
});

test('HTTP — создание, чтение, изменение и удаление во всех реестрах', async t => {
  const { request } = await serve(t);
  const buyer = await request('POST', '/clients', 201, client);
  const owner = await request('POST', '/clients', 201, { ...client, kind: 'Продавец', name: 'Владелец' });
  const property = await request('POST', '/properties', 201, { ...home, owner: owner.id });
  assert.equal(property.area, 92.15);
  assert.equal(property.address, home.address.trim());
  assert.equal(buyer.phone, '+79991234567');
  assert.equal(buyer.email, '');
  const operation = await request('POST', '/operations', 201, sale);
  assert.equal(operation.status, 'Планируется');
  assert.equal(operation.total, 4950000.15);
  assert.deepEqual(await request('GET', '/operations/1', 200), operation);
  await request('PUT', '/properties/1', 200, { ...property, address: 'Новый адрес', price: 7000000 });
  await request('PUT', '/clients/1', 200, { ...buyer, name: 'Новое имя' });
  const changed = await request('PUT', '/operations/1', 200, { ...sale, status: 'Отменена' });
  assert.equal(changed.address, 'Новый адрес');
  assert.equal(changed.name, 'Новое имя');
  assert.equal(changed.total, operation.total);
  assert.equal(changed.status, 'Отменена');
  for (const resource of ['/properties/1', '/clients/1']) {
    assert.equal((await request('DELETE', resource, 409)).error.code, 'LINKED_RECORDS');
    await request('GET', resource, 200);
  }
  for (const resource of ['/operations/1', '/properties/1', '/clients/1']) {
    await request('DELETE', resource, 204);
    assert.equal((await request('GET', resource, 404)).error.code, 'NOT_FOUND');
  }
});

test('HTTP — пагинация и поиск по адресу, клиенту, телефону и периоду', async t => {
  const { request } = await serve(t, { copy: fixture });
  const page = await request('GET', '/properties?limit=2&offset=2', 200);
  assert.deepEqual(page.items.map(row => row.id), [3, 4]);
  assert.equal(page.total, 7);
  const empty = await request('GET', '/clients?kind=Арендатор&offset=9', 200);
  assert.equal(empty.total, 2);
  assert.deepEqual(empty.items, []);
  assert.equal((await request('GET', '/clients?search=000002', 200)).items[0].id, 2);
  // Подстрока встречается в двух ФИО и в адресе «ул. Петровская».
  const matches = await request('GET', '/operations?search=пеТрОВ', 200);
  assert.deepEqual(matches.items.map(row => row.id), [6, 2, 3]);
  assert.equal((await request('GET', '/operations?search=Петров%20Павел', 200)).total, 2);
  const query = new URLSearchParams({ search: 'фРуНзЕ', home: 1, client: 2, kind: 'Аренда',
    status: 'Завершена', from: '2026-11-12', to: '2026-11-12', limit: 1 });
  const result = await request('GET', '/operations?' + query, 200);
  assert.equal(result.total, 1);
  assert.equal(result.items[0].id, 3);
});

test('HTTP — неверные ссылки, значения и попытка изменить ID не портят записи', async t => {
  const { request } = await serve(t, { copy: fixture });
  const old = await request('GET', '/operations/1', 200);
  const bad = await request('POST', '/operations', 422, { ...sale, client: 9999 });
  assert.equal(bad.error.code, 'INVALID_REFERENCE');
  assert.equal(bad.error.field, 'client');
  const missingHome = await request('PUT', '/operations/1', 422, { ...sale, home: 9999, status: 'Завершена' });
  assert.equal(missingHome.error.field, 'home');
  for (const [path, body, field] of [
    ['/clients', { ...client, phone: '123' }, 'phone'],
    ['/properties', { ...home, area: 0 }, 'area'],
    ['/operations', { ...sale, total: '2.009' }, 'total'],
    ['/operations', { ...sale, date: '2026-02-29' }, 'date'],
    ['/properties', { ...home, id: 8 }, 'id'],
    ['/properties', { ...home, extra: true }, 'extra'],
  ]) {
    const { error } = await request('POST', path, 400, body);
    assert.equal(error.field, field);
  }
  await request('PUT', '/operations/1', 400, { ...sale, id: 2, status: 'Завершена' });
  await request('PUT', '/operations/1', 400, sale);
  assert.deepEqual(await request('GET', '/operations/1', 200), old);
  assert.equal((await request('GET', '/operations', 200)).total, 6);
});

test('HTTP — некорректные фильтры, повторные параметры, ID и границы страницы', async t => {
  const { request } = await serve(t);
  for (const path of ['/clients?limit=0', '/clients?limit=101', '/properties?offset=-1',
    '/properties?limit=2&limit=3', '/clients?search=a&search=b', '/clients?status=Отменена',
    '/operations?from=2026-12-01&to=2026-11-30', '/operations?home=0', '/clients/1.5',
    '/properties/9007199254740992', '/operations/abc']) {
    assert.equal((await request('GET', path, 400)).error.code, 'INVALID_DATA');
  }
});

test('HTTP — маршруты, методы, ограничение JSON и запросы с чужого сайта', async t => {
  const { request } = await serve(t);
  await request('GET', '/missing', 404);
  await request('PATCH', '/clients/1', 405, client);
  await request('POST', '/dictionaries', 405, {});
  await request('OPTIONS', '/properties', 204);
  await request('POST', '/clients', 415, client, { headers: { 'Content-Type': 'text/plain' } });
  await request('POST', '/clients', 413, { ...client, name: 'А'.repeat(33000) });
  await request('POST', '/clients', 400, []);
  const malformed = await request('POST', '/clients', 400, undefined, { body: '{"name":' });
  assert.equal(malformed.error.code, 'INVALID_JSON');
  await request('POST', '/clients', 403, client, { headers: { Origin: 'https://other.invalid' } });
  assert.equal((await request('GET', '/clients', 200)).total, 0);
});

test('HTTP — повторное открытие файла и ошибка записи в режиме чтения', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agency-http-'));
  const file = join(dir, 'http.sqlite3');
  try {
    const writer = await serve(t, { file });
    const seller = await writer.request('POST', '/clients', 201, { ...client, kind: 'Продавец' });
    const row = await writer.request('POST', '/properties', 201, { ...home, owner: seller.id });
    await writer.close();
    const reader = await serve(t, { file, readOnly: true });
    try {
      assert.deepEqual(await reader.request('GET', '/properties/1', 200), row);
      const { error } = await reader.request('DELETE', '/properties/1', 503);
      assert.equal(error.code, 'DB_UNAVAILABLE');
      assert.deepEqual(await reader.request('GET', '/properties/1', 200), row);
    } finally { await reader.close(); }
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); }
});
