import { readFileSync } from 'node:fs';
import { calendarDate } from '../domain/validation.mjs';
import { connect } from './connection.mjs';

const daily = readFileSync(new URL('./queries/daily-summary.sql', import.meta.url), 'utf8');
const ranking = readFileSync(new URL('./queries/monthly-ranking.sql', import.meta.url), 'utf8');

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
