import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { transaction } from '../../src/storage/connection.mjs';
import { migrate } from '../../src/storage/migrations.mjs';

test('Переход с первой версии сохраняет старые сделки и блокирует новые дубли', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  for (const file of ['schema.sql', 'reference-data.sql']) {
    db.exec(readFileSync(new URL('../../src/storage/migrations/001/' + file, import.meta.url), 'utf8'));
  }
  const insert = "INSERT INTO operations(property_id,client_id,type_code,status_code,operation_date,amount_kopecks) VALUES (1,1,'sale','completed','2026-12-01',100)";
  db.exec(`PRAGMA user_version=1; PRAGMA application_id=0x48414731;
    INSERT INTO properties(type_code,address,area_centi_m2,offer_price_kopecks) VALUES ('apartment','Мира, 1',100,100);
    INSERT INTO clients(type_code,full_name,phone) VALUES ('buyer','Тест','79000000000');
    ${insert}; ${insert}; ${insert.replace("'sale'", "'rent'").replace('2026-12-01', '2020-01-01')};`);
  transaction(db, () => migrate(db));
  const details = db.prepare('SELECT * FROM v_property_details').get();
  assert.equal(details.rent_status, 'Уточнить срок');
  assert.equal(details.current_owner_id, null);
  assert.equal(details.occupied_through, null);
  const card = db.prepare('SELECT * FROM v_property_register').get();
  assert.equal(card.apartment_no, null);
  assert.equal(card.sales_count, 2);
  assert.equal(card.sale_status, 'Продан');
  db.exec("INSERT INTO clients(type_code,full_name,phone) VALUES ('seller','Владелец','79000000001')");
  assert.throws(() => db.exec(insert.replace('property_id,', 'owner_id,property_id,').replace('VALUES (', 'VALUES (2,')), /sale already/);
  db.exec("UPDATE properties SET apartment_no=7; UPDATE operations SET status_code='cancelled' WHERE id=2");
  assert.equal(db.prepare('SELECT address FROM v_operation_register').get().address, 'Мира, 1, кв. 7');
  assert.equal(db.prepare('SELECT sale_status FROM v_property_register').get().sale_status, 'Продан');
});

test('При откате инициализации не остаётся ни схемы, ни меток версии', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  assert.throws(() => transaction(db, () => {
    migrate(db);
    assert.equal(db.prepare('SELECT count(*) AS n FROM client_types').get().n, 4);
    throw Error('Прервано до фиксации');
  }), /Прервано до фиксации/);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 0);
  assert.equal(db.prepare('PRAGMA application_id').get().application_id, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM sqlite_schema').get().n, 0);
  transaction(db, () => migrate(db));
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 4);
});

test('Повторное открытие сохраняет данные и не дублирует справочники', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  transaction(db, () => migrate(db));
  db.exec("INSERT INTO clients(type_code,full_name,phone) VALUES ('buyer','Тест','79000000000')");
  const changes = db.prepare('SELECT total_changes() AS n');
  const before = changes.get().n;
  transaction(db, () => migrate(db));
  migrate(db, { readOnly: true });
  assert.equal(changes.get().n, before);
  assert.equal(db.prepare('SELECT full_name FROM clients').get().full_name, 'Тест');
  assert.equal(db.prepare('SELECT count(*) AS n FROM operation_statuses').get().n, 3);
});
