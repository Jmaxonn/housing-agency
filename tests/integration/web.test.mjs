import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openAgency } from 'housing-agency';
import { createApp } from '../../server/src/app.mjs';
import { signIn, testEmployee } from '../helpers/employee.mjs';
import { ApiError, createApi } from '../../client/src/api.ts';
import { compareEdits, initialValues } from '../../client/src/registry.ts';

// Два экземпляра клиента React используют настоящий HTTP-сервер и отдельный файл SQLite.
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'agency-web-'));
  const file = join(dir, 'agency.sqlite3');
  let server, db;
  async function stop() {
    if (server) await new Promise(resolve => server.close(resolve));
    db?.close();
    server = db = undefined;
  }
  t.after(async () => {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  });
  return async function start() {
    await stop();
    db = openAgency(file);
    const { employees, credentials } = await testEmployee(t);
    server = createApp(db, employees).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = `http://127.0.0.1:${server.address().port}/api/`;
    async function browser() {
      const cookie = await signIn(url.slice(0, -1), credentials);
      return createApi(url, (path, init) => fetch(path, { ...init, headers: { ...init.headers, Cookie: cookie } }));
    }
    return [await browser(), await browser()];
  };
}

const property = { address: 'Мира, 1', kind: 'Дом', price: '7000000', area: '97,25' };
const person = { name: 'Петров П. А.', phone: '+7 (999) 555-00-01', kind: 'Покупатель', email: '' };
const owner = { ...person, name: 'Иванова Анна', phone: '79995550002', kind: 'Продавец' };
const sale = { kind: 'Продажа', status: 'Завершена', date: '2026-12-21', total: '6500000,15' };

test('Списки владельцев, объектов и статусов соответствуют виду сделки в обоих офисах', async t => {
  const [a, b] = await fixture(t)();
  const seller = await a.save('clients', owner);
  const buyer = await a.save('clients', person);
  const landlord = await a.save('clients', { ...owner, kind: 'Арендодатель' });
  const tenant = await a.save('clients', { ...person, kind: 'Арендатор' });
  const house = await a.save('properties', { ...property, owner: seller.id });
  const room = await a.save('properties', { ...property, kind: 'Комната', apartment: '1', owner: landlord.id });
  assert.deepEqual((await b.page('clients', { owners: '1' })).items.map(c => c.id), [seller.id, landlord.id]);
  assert.deepEqual((await b.page('properties', { purpose: 'Аренда' })).items.map(h => h.id), [room.id]);
  assert.deepEqual((await b.page('properties', { purpose: 'Продажа' })).items.map(h => h.id), [house.id]);
  assert.equal((await b.page('properties', { listingStatus: 'Доступен' })).total, 1);
  assert.equal((await b.page('properties', { rentStatus: 'Свободен' })).total, 1);
  const lease = { ...sale, kind: 'Аренда', client: tenant.id, endDate: '2027-01-31' };
  await assert.rejects(a.save('operations', { ...lease, home: house.id }), { field: 'home' });
  await assert.rejects(b.save('operations', { ...sale, home: room.id, client: buyer.id }), { field: 'home' });
  await assert.rejects(a.save('operations', { ...lease, home: room.id, client: buyer.id }), { field: 'client' });
  await a.save('operations', { ...sale, home: house.id, client: buyer.id });
  await assert.rejects(b.save('operations', { ...lease, home: house.id }), { field: 'home' });
  assert.equal((await b.page('operations', {})).total, 1);
});

test('Два офиса бронируют один период, проверка и запись учитывают обе стороны аренды', async t => {
  const [a, b] = await fixture(t)();
  const landlord = await a.save('clients', { ...owner, kind: 'Арендодатель' });
  const home = await a.save('properties', { ...property, owner: landlord.id });
  const renter = await a.save('clients', { ...person, kind: 'Арендатор' });
  const fields = { ...sale, kind: 'Аренда', home: String(home.id), client: String(renter.id), endDate: '2027-01-31' };
  const result = await Promise.allSettled([a.save('operations', fields), b.save('operations', fields)]);
  assert.equal(result.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(result.find(r => r.status === 'rejected').reason.code, 'RENT_CONFLICT');
  const lease = result.find(r => r.status === 'fulfilled').value;
  assert.equal(lease.ownerName, landlord.name);
  assert.equal(lease.name, renter.name);
  assert.equal((await b.page('operations', { client: landlord.id })).total, 1);
  const checkDate = async (date, exclude) =>
    (await b.rental(fields.home, date, date, exclude, AbortSignal.timeout(5000))).conflict;
  assert.deepEqual(await checkDate(fields.endDate), { id: lease.id, date: fields.date, endDate: fields.endDate });
  assert.equal(await checkDate(fields.date, lease.id), null);
  assert.equal(await checkDate('2027-02-01'), null);
  await b.save('operations', { ...fields, status: 'Отменена' }, lease);
  assert.equal(await checkDate(fields.date), null);
  await a.save('operations', fields);
});

test('Веб-клиент → HTTP → SQLite — от регистрации до сводки и повторного запуска', async t => {
  const start = fixture(t);
  const [office, observer] = await start();
  const empty = await observer.workspace();
  assert.equal(empty.summary.operations.total, 0);
  assert.ok(empty.dictionaries.operationTypes.some(({ name }) => name === sale.kind));
  assert.equal(await observer.workspace(empty.version), undefined);
  const seller = await office.save('clients', owner);
  const home = await office.save('properties', { ...property, owner: seller.id });
  const client = await office.save('clients', person);
  const links = { home: String(home.id), client: String(client.id) };
  const fields = { ...initialValues('operations', undefined, links), ...sale };
  const operation = await office.save('operations', fields);
  const updated = await observer.workspace(empty.version);
  assert.equal(updated.summary.operations.completed, 1);
  assert.equal((await observer.page('clients', { search: '5550001' })).items[0].id, client.id);
  const linked = await observer.page('operations', { ...links, from: sale.date, to: sale.date, status: sale.status });
  assert.equal(linked.total, 1);
  assert.equal(linked.items[0].address, home.address);
  assert.equal(linked.items[0].name, client.name);
  assert.ok(operation.etag);
  await assert.rejects(office.remove('properties', home), { code: 'STALE_RECORD' });
  const sold = await office.get('properties', home.id);
  assert.equal(sold.owner, client.id);
  assert.equal(operation.owner, seller.id);
  assert.equal(operation.ownerName, seller.name);
  assert.equal((await observer.page('operations', { client: seller.id })).total, 1);
  assert.equal(sold.saleStatus, 'Продан');
  await assert.rejects(office.remove('properties', sold), { code: 'LINKED_RECORDS' });
  const [reopened] = await start();
  assert.equal((await reopened.workspace(updated.version)).summary.operations.completed, 1);
  const stored = await reopened.get('operations', operation.id);
  assert.equal(stored.total, 6500000.15);
  assert.deepEqual((await reopened.reports(AbortSignal.timeout(5000))).items,
    [{ kind: sale.kind, date: sale.date, count: 1, kopecks: '650000015' }]);
  await reopened.remove('operations', stored);
  assert.equal((await reopened.get('properties', home.id)).owner, seller.id);
  assert.equal((await reopened.get('properties', home.id)).saleStatus, 'Доступен');
  assert.deepEqual((await reopened.reports(AbortSignal.timeout(5000))).items, []);
  await reopened.remove('properties', home);
  await assert.rejects(reopened.save('operations', fields), e =>
    e instanceof ApiError && e.code === 'INVALID_REFERENCE' && e.field === 'home');
  await reopened.remove('clients', client);
  await reopened.remove('clients', seller);
  assert.equal((await reopened.workspace()).summary.clients.total, 0);
});

test('Одна квартира и два офиса — только одна продажа проходит, второй клиент получает причину', async t => {
  const [a, b] = await fixture(t)();
  const seller = await a.save('clients', owner);
  const flat = { ...property, kind: 'Квартира', apartment: '18', owner: seller.id };
  const home = await a.save('properties', flat);
  const buyer = await a.save('clients', person);
  const other = await b.save('clients', { ...person, name: 'Другой покупатель' });
  const fields = { ...sale, home: String(home.id), client: String(buyer.id) };
  const result = await Promise.allSettled([
    a.save('operations', fields), b.save('operations', { ...fields, client: String(other.id) }),
  ]);
  assert.equal(result.filter(r => r.status === 'fulfilled').length, 1);
  const rejected = result.find(r => r.status === 'rejected').reason;
  assert.equal(rejected.code, 'SALE_CONFLICT');
  assert.equal(rejected.field, 'home');
  assert.match(rejected.message, /уже продан/);
  assert.equal((await b.page('operations', { search: 'кв. 18' })).total, 1);
  assert.equal((await b.page('properties', { saleStatus: 'Продан', search: 'кв. 18' })).total, 1);
  assert.equal((await a.page('properties', { saleStatus: 'Доступен' })).total, 0);
  const second = await a.save('properties', { ...flat, apartment: '19' });
  assert.equal(second.saleStatus, 'Доступен');
  await a.save('operations', { ...fields, home: String(second.id) });
});

test('Веб-клиент — два офиса, конфликт версии, правки разных полей и удаление', async t => {
  const [a, b] = await fixture(t)();
  const seller = await a.save('clients', owner);
  const before = await a.save('properties', { ...property, owner: seller.id });
  const other = await b.get('properties', before.id);
  const original = initialValues('properties', before);
  const draft = { ...original, price: '6800000' };
  const changed = await b.save('properties', { ...original, address: 'Мира, 3' }, other);
  assert.notEqual(changed.etag, before.etag);
  await assert.rejects(a.save('properties', draft, before), { code: 'STALE_RECORD' });
  const latest = await a.get('properties', before.id);
  const { merged, conflicts } = compareEdits(original, draft, initialValues('properties', latest));
  assert.deepEqual(conflicts, []);
  const saved = await a.save('properties', merged, latest);
  assert.equal(saved.address, changed.address);
  assert.equal((await b.get('properties', saved.id)).price, 6800000);
  await assert.rejects(b.remove('properties', changed), { code: 'STALE_RECORD' });
  await a.remove('properties', saved);
  await assert.rejects(b.get('properties', saved.id), { code: 'NOT_FOUND' });
});
