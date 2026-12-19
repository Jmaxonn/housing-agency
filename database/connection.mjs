import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const applicationId = 0x48414731; // HAG1
const version = 1;

export class AgencyError extends Error {
  constructor(code, message, field, cause) {
    super(message, { cause });
    this.code = code;
    this.field = field;
  }
}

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

function initialize(db, readOnly) {
  const { application_id } = db.prepare('PRAGMA application_id').get();
  const { user_version } = db.prepare('PRAGMA user_version').get();
  if (user_version === 0 && application_id === 0 && !readOnly) {
    const existing = db.prepare("SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").get();
    if (!existing) {
      for (const file of ['schema.sql', 'reference-data.sql']) {
        db.exec(readFileSync(new URL(file, import.meta.url), 'utf8'));
      }
      db.exec('PRAGMA application_id = ' + applicationId);
      db.exec('PRAGMA user_version = ' + version);
      return;
    }
  }
  if (application_id !== applicationId || user_version !== version) {
    throw new AgencyError('INCOMPATIBLE_DB', 'Выберите базу «Жилищного агентства» версии 1.');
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
    if (readOnly) initialize(db, true);
    else transaction(db, () => initialize(db, false));
    db.function('contains_ci', { deterministic: true }, (value, lowerQuery) =>
      Number(value.toLowerCase().includes(lowerQuery)));
    return db;
  } catch (error) {
    db?.close();
    throw asAgencyError(error);
  }
}
