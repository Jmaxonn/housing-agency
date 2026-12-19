import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { transaction } from '../../src/storage/connection.mjs';
import { migrate } from '../../src/storage/migrations.mjs';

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
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 1);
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
