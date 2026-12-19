import { asAgencyError, AgencyError, connect, transaction } from './connection.mjs';
import { decimal, filters, identifier, invalid, record, tableFor, tables } from './validation.mjs';

const sources = ['properties', 'clients', 'v_operation_register'];
const lookupNames = ['property_types', 'client_types', 'operation_types', 'operation_statuses'];

function missing() {
  throw new AgencyError('NOT_FOUND', 'Запись отсутствует. Обновите список.');
}

function insert(db, table, fields) {
  // Имена таблиц и колонок берутся только из локальной схемы и record().
  const columns = Object.keys(fields).join(', ');
  const placeholders = Object.keys(fields).map(() => '?').join(', ');
  return db.prepare(`INSERT INTO ${table} (${columns}) VALUES (${placeholders}) RETURNING id`)
    .get(...Object.values(fields)).id;
}

export function openAgency(filename, options) {
  const db = connect(filename, options);
  let entries;
  try {
    entries = lookupNames.map(name => db.prepare(`SELECT code, name FROM ${name} ORDER BY rowid`).all());
  } catch (error) {
    db.close();
    throw asAgencyError(error);
  }
  const codes = entries.map(rows => new Map(rows.map(row => [row.name, row.code])));
  const labels = entries.map(rows => new Map(rows.map(row => [row.code, row.name])));

  function toCard(index, row) {
    const base = { id: row.id, kind: labels[index].get(row.type_code) };
    if (index === 0) {
      return {
        ...base, address: row.address, area: decimal(row.area_centi_m2, 'area'),
        price: decimal(row.offer_price_kopecks, 'price'),
      };
    }
    if (index === 1) {
      return { ...base, name: row.full_name, phone: row.phone, email: row.email ?? '' };
    }
    return {
      ...base, home: row.property_id, client: row.client_id, date: row.operation_date,
      status: row.status_name, total: decimal(row.amount_kopecks, 'total'),
      address: row.address, name: row.full_name,
    };
  }

  function list(index, query = {}, pagination) {
    tableFor(index);
    const { where, values } = filters(index, query, codes);
    const order = index === 2 ? 'operation_date DESC, id DESC' : 'id';
    let sql = `SELECT * FROM ${sources[index]}${where} ORDER BY ${order}`;
    if (pagination !== undefined) {
      const { limit, offset = 0 } = pagination ?? {};
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000 ||
          !Number.isSafeInteger(offset) || offset < 0) {
        invalid('pagination', 'Укажите размер страницы от 1 до 1000 и неотрицательное смещение.');
      }
      sql += ' LIMIT ? OFFSET ?';
      values.push(limit, offset);
    }
    return db.prepare(sql).all(...values).map(row => toCard(index, row));
  }

  function get(index, id) {
    tableFor(index);
    const row = db.prepare(`SELECT * FROM ${sources[index]} WHERE id = ?`).get(identifier(id));
    if (!row) missing();
    return toCard(index, row);
  }

  function create(index, id, fields) {
    const table = tableFor(index);
    if (id != null) invalid('id', 'Номер новой записи назначается автоматически.');
    return insert(db, table, record(index, fields, codes));
  }

  function update(index, id, fields) {
    const table = tableFor(index);
    const key = identifier(id);
    if (index === 2 && fields?.status === undefined) invalid('status', 'Укажите статус операции.');
    const data = record(index, fields, codes);
    if (fields.id !== undefined && identifier(fields.id) !== key) invalid('id', 'Номер записи изменить нельзя.');
    const assignments = Object.keys(data).map(name => name + ' = ?').join(', ');
    const result = db.prepare(`UPDATE ${table} SET ${assignments} WHERE id = ?`).run(...Object.values(data), key);
    if (!result.changes) missing();
    return key;
  }

  function remove(index, id) {
    const table = tableFor(index);
    const key = identifier(id);
    try {
      if (!db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(key).changes) missing();
      return key;
    } catch (error) {
      // SQLite возвращает SQLITE_CONSTRAINT_TRIGGER для явного ON DELETE RESTRICT.
      if (index !== 2 && [1811, 787].includes(error.errcode)) {
        throw new AgencyError('LINKED_RECORDS', 'Сначала удалите связанные операции.', undefined, error);
      }
      throw error;
    }
  }

  function snapshot() {
    return transaction(db, () => {
      const rows = tables.map((_, index) => list(index));
      rows[2] = rows[2].map(({ address, name, ...item }) => item).sort((a, b) => a.id - b.id);
      const next = tables.map(name => {
        const seq = db.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get(name)?.seq ?? 0;
        return identifier(seq + 1, 'next');
      });
      return { next, rows };
    }, 'DEFERRED');
  }

  // Копия прототипа содержит независимые счётчики, включая уже удалённые ID.
  function importSnapshot(copy) {
    if (!Array.isArray(copy?.rows) || !Array.isArray(copy.next) ||
        copy.rows.length !== 3 || copy.next.length !== 3) invalid('rows', 'Неверная структура копии.');
    return transaction(db, () => {
      for (const table of tables) {
        if (db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get() ||
            db.prepare('SELECT 1 FROM sqlite_sequence WHERE name=? AND seq>0').get(table)) {
          throw new AgencyError('NOT_EMPTY', 'Для импорта выберите новую базу.');
        }
      }
      return tables.map((table, index) => {
        const rows = copy.rows[index];
        const next = identifier(copy.next[index], 'next');
        if (!Array.isArray(rows)) invalid('rows', 'Ожидался список записей.');
        for (const row of rows) {
          const id = identifier(row?.id);
          if (id >= next) invalid('next', 'Следующий номер должен превышать все сохранённые номера.');
          if (index === 2 && row.status === undefined) invalid('status', 'В копии отсутствует статус операции.');
          insert(db, table, { id, ...record(index, row, codes) });
        }
        const updated = db.prepare('UPDATE sqlite_sequence SET seq=? WHERE name=?').run(next - 1, table);
        if (!updated.changes) db.prepare('INSERT INTO sqlite_sequence(name,seq) VALUES (?,?)').run(table, next - 1);
        return rows.length;
      });
    });
  }

  const methods = { list, get, create, update, remove, snapshot, importSnapshot };
  const api = {
    close: () => db.close(),
    dictionaries: () => structuredClone(entries),
  };
  for (const [name, method] of Object.entries(methods)) {
    api[name] = (...args) => {
      try {
        return method(...args);
      } catch (error) {
        throw asAgencyError(error);
      }
    };
  }
  return api;
}
