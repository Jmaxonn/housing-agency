import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openAgency, Registry } from 'housing-agency';

const projectFile = path => fileURLToPath(new URL('../../' + path, import.meta.url));

test('Запуск команд из другого каталога, выгрузка и защита данных от повторного импорта', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'agency-cli-'));
  t.after(() => rmSync(cwd, { force: true, recursive: true, maxRetries: 3 }));
  const run = (script, ...args) => spawnSync(process.execPath, [projectFile('scripts/' + script), ...args],
    { cwd, encoding: 'utf8', windowsHide: true, timeout: 10000 });
  const path = join(cwd, 'данные агентства', 'база.sqlite3');
  const copy = projectFile('examples/practice.json');
  const init = run('init.mjs', path, copy);
  assert.equal(init.status, 0, init.stderr);
  assert.equal(run('init.mjs', path, copy).status, 1);
  assert.equal(run('init.mjs', path).status, 0);
  const csv = run('export-daily.mjs', path, 'exports', '2026-11-02');
  assert.equal(csv.status, 0, csv.stderr);
  assert.match(readFileSync(join(cwd, 'exports', '2026-11-02.csv'), 'utf8'), /69000,00/);
  const db = openAgency(path, { readOnly: true });
  try {
    assert.equal(db.list(Registry.OPERATIONS).length, 5);
  } finally { db.close(); }
});
