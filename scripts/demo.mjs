import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openAgency } from 'housing-agency';
import { connect, transaction } from '../src/storage/connection.mjs';

const folder = new URL('../data/', import.meta.url);
const file = fileURLToPath(new URL('demo.sqlite3', folder));
const fresh = !existsSync(file);
mkdirSync(folder, { recursive: true });
const example = JSON.parse(readFileSync(new URL('../examples/prototype.json', import.meta.url), 'utf8'));
if (fresh) {
  const db = openAgency(file);
  try { db.importSnapshot(example); } finally { db.close(); }
} else {
  // Дополняем только исходные примеры. Новые записи пользователя не меняем.
  const db = connect(file);
  try {
    transaction(db, () => {
      const property = db.prepare(`UPDATE properties SET apartment_no=coalesce(apartment_no, ?),
        owner_id=coalesce(owner_id, ?) WHERE id=? AND address=?
        AND type_code=(SELECT code FROM property_types WHERE name=?)
        AND EXISTS(SELECT 1 FROM clients WHERE id=? AND full_name=?)
        AND NOT EXISTS (SELECT 1 FROM v_commitments o WHERE o.property_id=properties.id
          AND (o.owner_id IS NOT NULL AND o.owner_id<>? OR
            (SELECT type_code FROM clients WHERE id=?)<>CASE o.type_code WHEN 'sale' THEN 'seller' ELSE 'landlord' END))
        AND (owner_id IS NULL OR (type_code<>'house' AND apartment_no IS NULL))`);
      for (const p of example.rows[0]) {
        const owner = example.rows[1].find(c => c.id === p.owner);
        property.run(p.apartment ?? null, p.owner, p.id, p.address, p.kind, p.owner, owner.name, p.owner, p.owner);
      }
      const operation = db.prepare(`UPDATE operations SET owner_id=?, rent_end=coalesce(rent_end, ?)
        WHERE id=? AND property_id=? AND client_id=? AND operation_date=? AND owner_id IS NULL
        AND type_code=(SELECT code FROM operation_types WHERE name=?)
        AND EXISTS(SELECT 1 FROM properties p WHERE p.id=operations.property_id AND p.owner_id=?)
        AND NOT EXISTS (SELECT 1 FROM v_commitments other WHERE other.property_id=operations.property_id
                        AND other.type_code<>operations.type_code)
        AND (type_code<>'rent' OR NOT EXISTS (SELECT 1 FROM v_rentals r WHERE r.property_id=operations.property_id
          AND r.id<>operations.id AND r.operation_date<=? AND r.last_day>=operations.operation_date))`);
      for (const o of example.rows[2]) {
        operation.run(o.owner, o.endDate ?? null, o.id, o.home, o.client, o.date, o.kind, o.owner, o.endDate ?? null);
      }
    });
  } finally { db.close(); }
}
process.env.DB_PATH = file;
delete process.env.OFFICE_ORIGIN;
process.env.PORT ||= '3100';
await import('../server/src/server.mjs');
