import { readFileSync, mkdirSync, renameSync, writeFileSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { connect } from './connection.mjs';
import { calendarDate } from './validation.mjs';

const [daily, ranking] = readFileSync(new URL('report-queries.sql', import.meta.url), 'utf8')
  .trim().split(/;[ \t]*\r?\n/);

function query(filename, sql, params) {
  const db = connect(filename, { readOnly: true });
  try {
    const statement = db.prepare(sql);
    // Итог по многим операциям может превысить точный диапазон Number.
    statement.setReadBigInts(true);
    return statement.all(params);
  } finally {
    db.close();
  }
}

export function dailySummary(filename, day) {
  return query(filename, daily, { day: calendarDate(day) });
}

export function monthlyRanking(filename, asOf) {
  return query(filename, ranking, { as_of: calendarDate(asOf) });
}

export function yesterday(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
  return [String(d.getFullYear()).padStart(4, '0'), d.getMonth() + 1, d.getDate()]
    .map(x => String(x).padStart(2, '0')).join('-');
}

export function exportDaily(filename, directory, day = yesterday()) {
  const date = calendarDate(day);
  const rows = dailySummary(filename, date);
  const lines = ['Дата;Вид операции;Количество;Сумма (руб.)'];
  for (const row of rows) {
    const amount = row.total_kopecks;
    const rubles = `${amount / 100n},${String(amount % 100n).padStart(2, '0')}`;
    const label = '"' + row.type_name.replaceAll('"', '""') + '"';
    lines.push([date, label, row.operation_count, rubles].join(';'));
  }
  mkdirSync(directory, { recursive: true });
  const target = resolve(directory, date + '.csv');
  if (target.toLowerCase() === resolve(filename).toLowerCase()) {
    throw Error('Для CSV и базы данных нужны разные пути.');
  }
  const temp = target + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temp, '\uFEFF' + lines.join('\r\n') + '\r\n', { flag: 'wx', flush: true });
    renameSync(temp, target);
  } catch (error) {
    if (error.code !== 'EEXIST') {
      try { unlinkSync(temp); } catch { /* Файл не создан или недоступен. */ }
    }
    throw error;
  }
  return target;
}
