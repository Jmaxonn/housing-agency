import { readFileSync } from 'node:fs';
import { AgencyError } from '../domain/errors.mjs';

const applicationId = 0x48414731; // HAG1
// Номер версии совпадает с позицией шага в списке, начиная с 1.
const steps = [
  ['001/schema.sql', '001/reference-data.sql'],
  ['002/property-sale.sql'],
  ['003/rentals-owners.sql'],
  ['004/listings.sql'],
];

function incompatible() {
  throw new AgencyError('INCOMPATIBLE_DB', 'Неподходящий файл или версия базы «Жилищного агентства».');
}

// При записи соединение уже удерживает BEGIN IMMEDIATE. Ошибка откатывает все шаги.
export function migrate(db, { readOnly = false } = {}) {
  const { application_id: id } = db.prepare('PRAGMA application_id').get();
  const { user_version: version } = db.prepare('PRAGMA user_version').get();
  if (version === 0 && id === 0 && !readOnly) {
    if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'").get()) incompatible();
    db.exec('PRAGMA application_id = ' + applicationId);
  } else if (id !== applicationId || version < 1 || version > steps.length) {
    incompatible();
  }
  if (readOnly && version < steps.length) {
    throw new AgencyError('MIGRATION_REQUIRED', 'Сначала откройте базу с правом записи для обновления схемы.');
  }
  for (let i = version; i < steps.length; i++) {
    for (const file of steps[i]) {
      db.exec(readFileSync(new URL('./migrations/' + file, import.meta.url), 'utf8'));
    }
    db.exec('PRAGMA user_version = ' + (i + 1));
  }
}
