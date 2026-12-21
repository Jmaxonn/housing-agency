import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openAgency } from 'housing-agency';

const folder = new URL('../data/', import.meta.url);
const file = fileURLToPath(new URL('demo.sqlite3', folder));
if (!existsSync(file)) {
  mkdirSync(folder, { recursive: true });
  const db = openAgency(file);
  try {
    db.importSnapshot(JSON.parse(readFileSync(new URL('../examples/prototype.json', import.meta.url), 'utf8')));
  } finally { db.close(); }
}
process.env.DB_PATH = file;
delete process.env.OFFICE_ORIGIN;
process.env.PORT ||= '3100';
await import('../server/src/server.mjs');
