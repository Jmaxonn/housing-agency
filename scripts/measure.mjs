import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { connect, transaction } from '../src/storage/connection.mjs';
import { openAgency } from '../src/index.mjs';

function populate(file) {
  const db = connect(file);
  try {
    transaction(db, () => db.exec(`
      WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<10000)
      INSERT INTO properties (id, type_code, address, area_centi_m2, offer_price_kopecks)
      SELECT n, CASE n%3 WHEN 0 THEN 'house' WHEN 1 THEN 'apartment' ELSE 'room' END,
             'ул. Садовая, дом ' || n, 3500+n, 200000000+n FROM seq;

      INSERT INTO clients (id, type_code, full_name, phone)
      SELECT id, CASE id%4 WHEN 0 THEN 'tenant' WHEN 1 THEN 'buyer'
                           WHEN 2 THEN 'seller' ELSE 'landlord' END,
             'Иванов Пётр Иванович №' || id, printf('+7999%07d',id)
      FROM properties;

      INSERT INTO operations (id, property_id, client_id, type_code, status_code, operation_date, amount_kopecks)
      SELECT id, id, id, CASE id%2 WHEN 0 THEN 'sale' ELSE 'rent' END,
             CASE id%3 WHEN 0 THEN 'cancelled' WHEN 1 THEN 'completed' ELSE 'planned' END,
             date('2026-01-01', '+' || (id%365) || ' days'), 1000000+id
      FROM properties;
      ANALYZE;
    `));
    for (const table of ['properties', 'clients', 'operations']) {
      assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 10000);
    }
    console.log('Node', process.version, 'SQLite', db.prepare('SELECT sqlite_version() AS v').get().v);
  } finally { db.close(); }
}

const cases = [
  ['Объекты', { search: 'дОМ 9999' }, { kind: 'Комната' }],
  ['Клиенты', { search: 'иВАНОВИЧ №9999' }, { kind: 'Арендатор' }],
  ['Операции', { search: 'ИВАНОВИЧ №9999' },
    { kind: 'Продажа', status: 'Завершена', from: '2026-04-01', to: '2026-04-30' }],
];
const tasks = ['страница', 'поиск', 'фильтр'];
const dir = mkdtempSync(join(tmpdir(), 'agency-perf-'));
const file = join(dir, 'test.sqlite3');
let db;
try {
  populate(file);
  db = openAgency(file, { readOnly: true });
  const result = [];
  for (const [index, [name, search, filters]] of cases.entries()) {
    for (const [task, query] of [{}, search, filters].entries()) {
      const ms = [];
      for (let i = 0; i < 30; i++) {
        const start = performance.now();
        const page = db.list(index, query, { limit: 10 });
        ms.push(performance.now() - start);
        assert.equal(page.length, task === 1 ? 1 : 10);
        if (task === 1) assert.equal(page[0].id, 9999);
      }
      ms.sort((a, b) => a - b);
      const passed = ms.filter(x => x <= 1000).length;
      result.push({ 'Реестр': name, 'Запрос': tasks[task], 'p95, мс': +ms[28].toFixed(2),
        'Максимум, мс': +ms[29].toFixed(2), 'До 1 с': passed });
      if (passed < 29) process.exitCode = 1;
    }
  }
  console.table(result);
} finally {
  db?.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
