import { DatabaseSync } from 'node:sqlite';
import { AgencyError } from '../domain/errors.mjs';
import { migrate } from './migrations.mjs';

export function asAgencyError(error) {
  if (error instanceof AgencyError) return error;
  if (error.errcode === 787) {
    return new AgencyError('INVALID_REFERENCE', 'Выберите существующие объект и клиента.', undefined, error);
  }
  if ((error.errcode & 255) === 19) {
    return new AgencyError('INVALID_DATA', 'Проверьте значения полей записи.', undefined, error);
  }
  return new AgencyError('DB_UNAVAILABLE', 'Проверьте доступ к файлу базы и повторите действие.', undefined, error);
}

export function transaction(db, work, mode = 'IMMEDIATE') {
  db.exec('BEGIN ' + mode);
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

export function connect(filename, { readOnly = false } = {}) {
  let db;
  try {
    db = new DatabaseSync(filename, { readOnly, timeout: 5000, enableForeignKeyConstraints: true });
    db.exec('PRAGMA foreign_keys = ON; PRAGMA trusted_schema = OFF;');
    if (!db.prepare('PRAGMA foreign_keys').get().foreign_keys) {
      throw new AgencyError('DB_UNAVAILABLE', 'Не удалось включить проверку связей.');
    }
    if (readOnly) migrate(db, { readOnly });
    else transaction(db, () => migrate(db));
    db.function('contains_ci', { deterministic: true }, (value, lowerQuery) =>
      Number((value ?? '').toLowerCase().includes(lowerQuery)));
    return db;
  } catch (error) {
    db?.close();
    throw asAgencyError(error);
  }
}
