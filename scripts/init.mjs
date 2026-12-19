import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { openAgency } from '../src/index.mjs';

const [path = 'data/housing-agency.sqlite3', json, ...extra] = process.argv.slice(2);
let db;
try {
  if (extra.length) throw Error('Укажите файл базы и, при необходимости, одну JSON-копию.');
  const copy = json ? JSON.parse(readFileSync(json, 'utf8').replace(/^\uFEFF/, '')) : null;
  const filename = resolve(path);
  mkdirSync(dirname(filename), { recursive: true });
  db = openAgency(filename);
  if (json) {
    const [homes, clients, operations] = db.importSnapshot(copy);
    console.log(`Загружено объектов — ${homes}, клиентов — ${clients}, операций — ${operations}.`);
  }
  console.log(`База готова — ${filename}`);
} catch (error) {
  console.error(error.message, error.field ?? '');
  process.exitCode = 1;
} finally {
  db?.close();
}
