import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { dailySummary, exportDaily, monthlyRanking, openAgency } from '../../src/index.mjs';
import { connect, transaction } from '../../src/storage/connection.mjs';
import { yesterday } from '../../src/reports/export-daily.mjs';

const fixture = name => JSON.parse(readFileSync(new URL(`../../examples/${name}.json`, import.meta.url), 'utf8'));
const prototype = fixture('prototype');
const invalid = { code: 'INVALID_DATA' };
const home = { address: '  ул. Садовая, 7 ', kind: 'Дом', area: '1,01', price: '1.15' };
const client = { name: ' Анна Петрова ', kind: 'Покупатель', phone: '+7 (999) 123-45-67' };
const owner = { name: 'Николай Волков', kind: 'Продавец', phone: '79991234568' };
const landlord = { ...owner, kind: 'Арендодатель' };
const tenant = { ...client, kind: 'Арендатор' };
function participants(db, rent = false) {
  db.create(1, null, rent ? tenant : client);
  db.create(1, null, rent ? landlord : owner);
  db.create(0, null, { ...home, owner: 2 });
}
const sale = { home: 1, client: 1, kind: 'Продажа', total: '123.45', date: '2028-02-29' };

function setup(t, copy) {
  const dir = mkdtempSync(join(tmpdir(), 'agency-test-'));
  const file = join(dir, 'test.sqlite3');
  const db = openAgency(file);
  const sql = connect(file);
  t.after(() => {
    sql.close();
    db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  if (copy) db.importSnapshot(copy);
  return { db, sql, file, dir };
}

function check(sql) {
  assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(sql.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
}

test('Назначение определяется владельцем и защищено при изменении клиента, объекта и операции', t => {
  const { db, sql } = setup(t);
  participants(db);
  db.create(1, null, landlord);
  db.create(1, null, tenant);
  const lease = { ...sale, client: 4, kind: 'Аренда', status: 'Планируется', date: '2098-01-01', endDate: '2098-01-31' };
  for (const id of [null, 1, 4]) {
    assert.throws(() => db.create(0, null, { ...home, owner: id }), { ...invalid, field: 'owner' });
  }
  assert.equal(db.get(0, 1).purpose, 'Продажа');
  assert.equal(db.get(0, 1).rentStatus, undefined);
  assert.throws(() => db.create(2, null, lease), { ...invalid, field: 'home' });
  assert.throws(() => db.create(2, null, { ...sale, client: 4 }), { ...invalid, field: 'client' });
  db.update(1, 2, { ...owner, kind: 'Арендодатель' });
  assert.equal(db.get(0, 1).purpose, 'Аренда');
  assert.equal(db.get(0, 1).saleStatus, undefined);
  assert.throws(() => db.create(2, null, sale), { ...invalid, field: 'home' });
  const id = db.create(2, null, lease);
  assert.throws(() => db.update(1, 2, owner), { ...invalid, field: 'kind' });
  assert.throws(() => db.update(1, 4, client), { ...invalid, field: 'kind' });
  assert.throws(() => db.update(0, 1, { ...home, owner: 3 }), { ...invalid, field: 'owner' });
  assert.throws(() => db.update(2, id, { ...sale, status: 'Планируется' }), { ...invalid, field: 'home' });
  assert.throws(() => sql.exec("UPDATE operations SET type_code='sale', rent_end=NULL, client_id=1"), /wrong listing/);
  assert.throws(() => sql.exec("UPDATE clients SET type_code='seller' WHERE id=2"), /role locked/);
  db.update(2, id, { ...lease, status: 'Отменена' });
  db.update(1, 2, owner);
  assert.throws(() => db.update(2, id, lease), { ...invalid, field: 'home' });
  assert.equal(db.get(0, 1).purpose, 'Продажа');
  check(sql);
});

test('Аренда включает обе даты, учитывает брони, перенос и отмену', t => {
  const { db, sql } = setup(t);
  participants(db, true);
  const rent = { ...sale, kind: 'Аренда', date: '2027-01-05', endDate: '2027-01-10', status: 'Завершена' };
  const conflict = { code: 'RENT_CONFLICT', field: 'endDate' };
  for (const endDate of [undefined, '2027-02-29', '2027-01-04']) {
    assert.throws(() => db.create(2, null, { ...rent, endDate }), { ...invalid, field: 'endDate' });
  }
  assert.throws(() => db.create(2, null, { ...rent, client: 2 }), { ...invalid, field: 'client' });
  const id = db.create(2, null, rent);
  db.update(2, id, { ...rent, total: '150' });
  for (const [first, last] of [['01','05'], ['06','08'], ['04','11'], ['10','11']]) {
    assert.throws(() => db.create(2, null, { ...rent, status: 'Планируется',
      date: '2027-01-' + first, endDate: '2027-01-' + last }), conflict);
  }
  const next = { ...rent, status: 'Планируется', date: '2027-01-11', endDate: '2027-01-11' };
  const booking = db.create(2, null, next);
  assert.throws(() => db.update(2, id, { ...rent, endDate: next.date }), conflict);
  assert.throws(() => sql.prepare("UPDATE operations SET rent_end='2027-01-11' WHERE id=?").run(id), /rent overlap/);
  db.update(2, booking, { ...next, status: 'Отменена' });
  db.update(2, id, { ...rent, endDate: next.date });
  assert.throws(() => db.update(2, booking, next), conflict);
  const second = db.create(0, null, { ...home, address: 'Мира, 2', owner: 2 });
  db.create(2, null, { ...rent, home: second });
  check(sql);
});

test('Занятость на сегодня и история сторон после перехода собственности', t => {
  const { db, sql } = setup(t);
  participants(db, true);
  const { today, yesterday } = sql.prepare("SELECT date('now','localtime') today, date('now','localtime','-1 day') yesterday").get();
  const rent = { ...sale, kind: 'Аренда', date: yesterday, endDate: today, status: 'Планируется' };
  const id = db.create(2, null, rent);
  assert.equal(db.get(0, 1).rentStatus, 'В резерве');
  db.update(2, id, { ...rent, status: 'Завершена' });
  assert.equal(db.get(0, 1).rentStatus, 'Сдан');
  assert.equal(db.get(0, 1).occupiedThrough, today);
  db.update(2, id, { ...rent, status: 'Завершена', endDate: yesterday });
  assert.equal(db.get(0, 1).rentStatus, 'Свободен');
  db.update(1, 2, owner);
  db.update(1, 1, client);
  const purchase = db.create(2, null, { ...sale, date: today, status: 'Завершена' });
  assert.equal(db.get(0, 1).owner, 1);
  assert.equal(db.get(2, id).owner, 2);
  assert.equal(db.get(2, purchase).owner, 2);
  assert.throws(() => db.remove(1, 2), { code: 'LINKED_RECORDS' });
  db.update(2, purchase, { ...sale, date: today, status: 'Отменена' });
  assert.equal(db.get(0, 1).owner, 2);
});

test('Для квартиры и комнаты нужен отдельный номер, у дома его нет', t => {
  const { db, sql } = setup(t);
  db.create(1, null, owner);
  for (const kind of ['Квартира', 'Комната']) {
    for (const apartment of [undefined, '', 0, -1, 1.5, 'abc', '1000000']) {
      assert.throws(() => db.create(0, null, { ...home, kind, apartment }), { ...invalid, field: 'apartment' });
    }
    const id = db.create(0, null, { ...home, owner: 1, kind, apartment: '45' });
    assert.equal(db.get(0, id).apartment, 45);
    assert.throws(() => sql.prepare('UPDATE properties SET apartment_no=NULL WHERE id=?').run(id), /missing apartment/);
    db.update(0, id, { ...home, apartment: 45 });
    assert.equal(db.get(0, id).apartment, undefined);
  }
  assert.throws(() => sql.exec("UPDATE properties SET type_code='room'"), /missing apartment/);
});

test('Резерв, продажа, отмена и повторная активация проверяются и в SQLite', t => {
  const { db, sql } = setup(t);
  participants(db);
  const planned = db.create(2, null, sale);
  const done = { ...sale, status: 'Завершена' };
  assert.equal(db.get(0, 1).saleStatus, 'В резерве');
  for (const fields of [sale, done]) assert.throws(() => db.create(2, null, fields), { code: 'SALE_CONFLICT' });
  db.update(2, planned, done);
  assert.equal(db.get(0, 1).saleStatus, 'Продан');
  const cancelled = { ...sale, status: 'Отменена' };
  const other = db.create(2, null, cancelled);
  assert.throws(() => db.update(2, other, done), { code: 'SALE_CONFLICT' });
  assert.throws(() => sql.prepare("UPDATE operations SET status_code='planned' WHERE id=?").run(other), /sale already/);
  db.update(2, planned, cancelled);
  assert.equal(db.get(0, 1).saleStatus, 'Доступен');
  db.update(2, other, done);
  assert.equal(db.get(0, 1).saleStatus, 'Продан');
  db.remove(2, other);
  assert.equal(db.get(0, 1).saleStatus, 'Доступен');
});

test('T01. Пустая база, справочники, создание карточек и високосная дата', t => {
  const { db, sql } = setup(t);
  assert.deepEqual(db.snapshot(), { next: [1, 1, 1], rows: [[], [], []] });
  assert.deepEqual(db.dictionaries().map(d => d.length), [3, 4, 2, 3]);
  participants(db);
  assert.equal(db.create(2, null, sale), 1);
  assert.deepEqual(db.get(2, 1), { ...sale, id: 1, total: 123.45, address: home.address.trim(),
    name: client.name.trim(), owner: 2, ownerName: owner.name, status: 'Планируется' });
  assert.equal(db.get(1, 1).phone, '+79991234567');
  assert.equal(sql.prepare('SELECT email FROM clients').get().email, null);
  const row = sql.prepare('SELECT * FROM properties').get();
  assert.equal(row.area_centi_m2, 101);
  assert.equal(row.offer_price_kopecks, 115);
  assert.equal(db.create(1, null, client), 3);
  check(sql);
});

test('T02. Границы, форматы и точность хранения', t => {
  const { db } = setup(t, prototype);
  for (const [i, key, values] of [
    [0, 'address', [' ', 'А'.repeat(251), 'x\0y']], [0, 'area', [0, -1, 1.001, '1e5', '90071992547409.92']],
    [0, 'price', ['', '10000000000', '0.001', NaN]], [1, 'name', [' ', 'И'.repeat(151)]],
    [1, 'phone', ['123456789', '+1234567890123456', '123456789a', '++79991234567']],
    [1, 'email', ['a@', '@a', 'a@@b', 'a b@c']], [2, 'total', [0, 0.001, -1, Infinity]],
    [2, 'date', ['0000-01-01', '2026-02-29', '2028-04-31', '2026-00-01', '2026-1-2']],
    [2, 'status', ['Ошибка']], [2, 'kind', ['Обмен']],
  ]) {
    for (const value of values) {
      assert.throws(() => db.update(i, 1, { ...db.get(i, 1), [key]: value }), { ...invalid, field: key });
    }
  }
  assert.deepEqual(db.snapshot(), prototype);
  db.update(0, 1, { ...home, address: 'А'.repeat(250), area: '90071992547409.90', price: '9999999999,99' });
  assert.equal(db.get(0, 1).price, 9999999999.99);
  db.update(1, 1, { ...client, name: 'И'.repeat(150), email: ' i@example.ru ' });
  assert.equal(db.get(1, 1).email, 'i@example.ru');
  assert.throws(() => db.update(0, 1, { ...home, id: 2 }), invalid);
  assert.throws(() => db.get(1, 999), { code: 'NOT_FOUND' });
});

test('T03. Внешние ключи и недействительные ссылки при записи', t => {
  const { db, sql } = setup(t, prototype);
  for (const key of ['home', 'client']) {
    assert.throws(() => db.create(2, null, { ...sale, [key]: 999 }), { code: 'INVALID_REFERENCE' });
    assert.throws(() => db.update(2, 1, { ...db.get(2, 1), [key]: 999 }), { code: 'INVALID_REFERENCE' });
  }
  assert.throws(() => sql.exec("UPDATE operations SET status_code='unknown'"), { errcode: 787 });
  assert.deepEqual(db.snapshot(), prototype);
  check(sql);
});

test('T04. Защита ID и запрет удаления даже при отменённой операции', t => {
  const { db, sql } = setup(t);
  participants(db);
  db.create(2, null, { ...sale, status: 'Отменена' });
  for (const index of [0, 1]) assert.throws(() => db.remove(index, 1), { code: 'LINKED_RECORDS' });
  for (const table of ['properties', 'clients', 'operations']) {
    assert.throws(() => sql.exec(`UPDATE ${table} SET rowid=50`), /immutable/);
  }
  db.remove(2, 1);
  assert.throws(() => sql.exec('UPDATE properties SET id=50'), /immutable/);
  for (const i of [0, 1]) db.remove(i, 1);
  assert.throws(() => db.remove(2, 1), { code: 'NOT_FOUND' });
  assert.equal(db.create(0, null, { ...home, owner: 2 }), 2);
  check(sql);
});

test('T05. Поиск, совместные фильтры, обновление журнала без пересчёта суммы', t => {
  const { db } = setup(t, prototype);
  assert.equal(db.list(0, { search: 'фРуНзЕ' }).length, 1);
  assert.equal(db.list(1, { kind: 'Арендатор' }).length, 2);
  assert.equal(db.list(1, { search: '000002' }).length, 1);
  assert.equal(db.list(2, { home: 1 }).length, 1);
  assert.equal(db.list(2, { client: '2' }).length, 2);
  const filter = { home: 1, client: 2, kind: 'Аренда', status: 'Завершена',
    from: '2026-11-01', to: '2026-11-30', search: 'ФРУНЗЕ' };
  assert.deepEqual(db.list(2, filter).map(x => x.id), [3]);
  assert.deepEqual(db.list(2, { search: 'ZZZ' }), []);
  assert.deepEqual(db.list(0, { search: "%' OR 1=1 --" }), []);
  assert.throws(() => db.list(2, { from: filter.to, to: filter.from }), invalid);
  assert.throws(() => db.list(0, { status: 'Отменена' }), invalid);
  assert.throws(() => db.list(0, {}, { limit: -1 }), invalid);
  assert.deepEqual(db.list(2, {}, { limit: 2, offset: 2 }), db.list(2).slice(2, 4));
  db.update(0, 1, { ...db.get(0, 1), price: 5500000, address: 'Новый адрес' });
  db.update(1, 2, { ...db.get(1, 2), name: 'Семён Чернов' });
  const result = db.list(2, { ...filter, from: '2026-11-12', to: '2026-11-12', search: 'сЕМЁн' });
  assert.equal(result.length, 1);
  assert.equal(result[0].address, 'Новый адрес, кв. 12');
  assert.equal(db.get(2, 1).total, 4800000);
});

test('T06. Ошибка внутри транзакции, откат и повторное открытие', t => {
  const { db, sql, file } = setup(t, prototype);
  assert.throws(() => transaction(sql, () => {
    sql.exec('UPDATE operations SET amount_kopecks=100; UPDATE operations SET client_id=999');
  }), { errcode: 787 });
  const reader = openAgency(file, { readOnly: true });
  try {
    assert.deepEqual(reader.snapshot(), prototype);
    assert.throws(() => reader.remove(2, 1), { code: 'DB_UNAVAILABLE' });
    db.remove(2, 1);
    assert.deepEqual(reader.snapshot().rows.map(r => r.length), [7, 6, 5]);
  } finally { reader.close(); }
  check(sql);
});

test('T07. Сводка, повторный CSV и рейтинг отдельно по видам', t => {
  const { file, dir } = setup(t, fixture('practice'));
  const day = '2026-11-02';
  const summary = dailySummary(file, day);
  assert.deepEqual(summary.map(x => [x.type_code, x.operation_count, x.total_kopecks]), [['rent', 2n, 6900000n]]);
  const out = join(dir, 'csv');
  const path = exportDaily(file, out, day);
  assert.equal(exportDaily(file, out, day), path);
  assert.deepEqual(readdirSync(out), ['2026-11-02.csv']);
  assert.match(readFileSync(path, 'utf8'), /2026-11-02;"Аренда";2;69000,00\r\n$/);
  assert.deepEqual(monthlyRanking(file, '2026-12-06').map(x => [x.property_id, x.total_kopecks]),
    [[3n, 3500000n], [1n, 3400000n], [2n, 815000000n]]);
  assert.equal(yesterday(new Date(2028, 2, 1, 1)), '2028-02-29');
  assert.equal(yesterday(new Date(2027, 0, 1)), '2026-12-31');
});

test('Ограничения SQLite при обходе модуля ввода', t => {
  const { sql } = setup(t, prototype);
  for (const expr of [
    "clients SET phone='+123456789x'", "clients SET email='a@@b'", "clients SET full_name=' '",
    "properties SET area_centi_m2=2.5", "properties SET address=''", "properties SET type_code='x'",
    "operations SET amount_kopecks=0", "operations SET operation_date='2026-02-29'",
    "operations SET operation_date='2028-04-31'", "operations SET operation_date='0000-01-01'",
  ]) assert.throws(() => sql.exec('UPDATE ' + expr), e => (e.errcode & 255) === 19);
  check(sql);
});

test('Перенос JSON целиком, сохранение счётчиков и защита от перезаписи', t => {
  const { db, sql } = setup(t);
  const broken = structuredClone(prototype);
  broken.rows[2].at(-1).client = 999;
  assert.throws(() => db.importSnapshot(broken), { code: 'INVALID_REFERENCE' });
  assert.deepEqual(db.snapshot().next, [1, 1, 1]);
  const copy = structuredClone(prototype);
  copy.next = [11, 21, 31];
  assert.deepEqual(db.importSnapshot(copy), [7, 6, 6]);
  assert.deepEqual(db.snapshot(), copy);
  assert.throws(() => db.importSnapshot(copy), { code: 'NOT_EMPTY' });
  assert.equal(db.create(0, null, { ...home, owner: 3 }), 11);
  assert.equal(db.create(1, null, client), 21);
  assert.equal(db.create(2, null, { ...sale, home: 11 }), 31);
  check(sql);
});

test('Защита чужого файла и неизвестной версии схемы', t => {
  const { file, dir, sql } = setup(t);
  const other = join(dir, 'other.sqlite3');
  const db = new DatabaseSync(other);
  db.exec('CREATE TABLE sqliteData (id INTEGER PRIMARY KEY)');
  db.close();
  assert.throws(() => openAgency(other), { code: 'INCOMPATIBLE_DB' });
  const inspect = new DatabaseSync(other, { readOnly: true });
  try {
    assert.equal(inspect.prepare('SELECT count(*) AS n FROM sqlite_schema').get().n, 1);
  } finally { inspect.close(); }
  sql.exec('PRAGMA user_version=9');
  assert.throws(() => openAgency(file), { code: 'INCOMPATIBLE_DB' });
  assert.equal(sql.prepare('PRAGMA user_version').get().user_version, 9);
});

test('Аварийный выход процесса до COMMIT сохраняет предыдущие данные', t => {
  const { file, db, sql } = setup(t, prototype);
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { DatabaseSync } from 'node:sqlite';
    const db = new DatabaseSync(process.argv[1]);
    db.exec('PRAGMA cache_size=1; BEGIN IMMEDIATE; DELETE FROM operations; DELETE FROM properties; DELETE FROM clients;');
    process.exit(37);
  `, file], { timeout: 10000, windowsHide: true });
  assert.equal(result.status, 37, String(result.stderr));
  assert.deepEqual(db.snapshot(), prototype);
  check(sql);
});

test('Декабрь при смене года, первые пять, равные суммы и границы периода', t => {
  const { db, file } = setup(t);
  db.create(1, null, tenant);
  db.create(1, null, landlord);
  for (let id = 1; id <= 7; id++) {
    db.create(0, null, { ...home, owner: 2, address: 'Дом ' + id });
    db.create(2, null, { ...sale, kind: 'Аренда', home: id, date: '2026-12-31', endDate: '2026-12-31', status: 'Завершена' });
  }
  for (const date of ['2026-11-30', '2026-12-01', '2027-01-01']) {
    db.create(2, null, { ...sale, kind: 'Аренда', home: 7, date, endDate: date, status: 'Завершена' });
  }
  const top = monthlyRanking(file, '2027-01-31');
  assert.deepEqual(top.map(x => x.property_id), [7n, 1n, 2n, 3n, 4n]);
  assert.equal(top[0].total_kopecks, 24690n);
});

test('Пропущенный статус при импорте и правке не заменяет завершённую операцию плановой', t => {
  const { db } = setup(t);
  const broken = structuredClone(prototype);
  const operation = broken.rows[2][2];
  delete operation.status;
  assert.throws(() => db.importSnapshot(broken), { ...invalid, field: 'status' });
  db.importSnapshot(prototype);
  assert.throws(() => db.update(2, operation.id, operation), { ...invalid, field: 'status' });
  assert.equal(db.get(2, operation.id).status, 'Завершена');
});
