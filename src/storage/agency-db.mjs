import { AgencyError, invalid } from '../domain/errors.mjs';
import { Registry } from '../domain/registries.mjs';
import { identifier } from '../domain/validation.mjs';
import { asAgencyError, connect, transaction } from './connection.mjs';
import { filters } from './filters.mjs';
import { record, tableFor, tables, toCard } from './records.mjs';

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

  function selectRows(index, { where, values }, pagination) {
    const order = index === Registry.OPERATIONS ? 'operation_date DESC, id DESC' : 'id';
    let sql = `SELECT * FROM ${sources[index]}${where} ORDER BY ${order}`;
    if (pagination !== undefined) {
      const { limit, offset = 0 } = pagination ?? {};
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000 ||
          !Number.isSafeInteger(offset) || offset < 0) {
        invalid('pagination', 'Укажите размер страницы от 1 до 1000 и неотрицательное смещение.');
      }
      sql += ' LIMIT ? OFFSET ?';
      values = [...values, limit, offset];
    }
    return db.prepare(sql).all(...values).map(row => toCard(index, row, labels));
  }

  function list(index, query = {}, pagination) {
    tableFor(index);
    return selectRows(index, filters(index, query, codes), pagination);
  }

  function page(index, query = {}, { limit = 10, offset = 0 } = {}) {
    tableFor(index);
    const filter = filters(index, query, codes);
    // Список и общее число совпадений должны относиться к одному состоянию базы.
    return transaction(db, () => {
      const items = selectRows(index, filter, { limit, offset });
      const count = db.prepare(`SELECT count(*) AS total FROM ${sources[index]}${filter.where}`);
      const { total } = count.get(...filter.values);
      return { items, total, limit, offset };
    }, 'DEFERRED');
  }

  function get(index, id) {
    tableFor(index);
    const row = db.prepare(`SELECT * FROM ${sources[index]} WHERE id = ?`).get(identifier(id));
    if (!row) missing();
    return toCard(index, row, labels);
  }

  function create(index, id, fields) {
    const table = tableFor(index);
    if (id != null) invalid('id', 'Номер новой записи назначается автоматически.');
    return insert(db, table, record(index, fields, codes));
  }

  function update(index, id, fields) {
    const table = tableFor(index);
    const key = identifier(id);
    if (index === Registry.OPERATIONS && fields?.status === undefined) invalid('status', 'Укажите статус операции.');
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
      if (index !== Registry.OPERATIONS && [1811, 787].includes(error.errcode)) {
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
  function importSnapshot(copy, { demo = false } = {}) {
    if (!Array.isArray(copy?.rows) || !Array.isArray(copy.next) ||
        copy.rows.length !== 3 || copy.next.length !== 3) invalid('rows', 'Неверная структура копии.');
    return transaction(db, () => {
      if (demo && tables.some(table => db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get())) {
        throw new AgencyError('NOT_EMPTY', 'Учебные данные можно загрузить только в пустую базу.');
      }
      if (demo) {
        db.exec("DELETE FROM sqlite_sequence WHERE name IN ('operations','clients','properties')");
      }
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
          if (index === Registry.OPERATIONS && row.status === undefined) invalid('status', 'В копии отсутствует статус операции.');
          insert(db, table, { id, ...record(index, row, codes) });
        }
        const updated = db.prepare('UPDATE sqlite_sequence SET seq=? WHERE name=?').run(next - 1, table);
        if (!updated.changes) db.prepare('INSERT INTO sqlite_sequence(name,seq) VALUES (?,?)').run(table, next - 1);
        return rows.length;
      });
    });
  }

  function overview() {
    return transaction(db, () => {
      const result = {};
      for (const table of tables) {
        const groups = db.prepare(`SELECT type_code, count(*) AS n FROM ${table} GROUP BY type_code`).all();
        result[table] = Object.fromEntries(groups.map(row => [row.type_code, row.n]));
        result[table].total = groups.reduce((sum, row) => sum + row.n, 0);
      }
      result.operations.completed = db.prepare("SELECT count(*) AS n FROM operations WHERE status_code='completed'").get().n;
      return result;
    }, 'DEFERRED');
  }

  function reports() {
    return db.prepare(`
      SELECT d.operation_date AS date, t.name AS kind, d.operation_count AS count,
             CAST(d.total_kopecks AS TEXT) AS kopecks
      FROM v_daily_completed_operations d
      JOIN operation_types t ON t.code = d.type_code
      ORDER BY d.operation_date DESC, d.type_code
    `).all();
  }

  function revision() {
    // total_changes учитывает это соединение, data_version — остальные.
    const { changes } = db.prepare('SELECT total_changes() AS changes').get();
    return `${changes}:${db.prepare('PRAGMA data_version').get().data_version}`;
  }

  const methods = {
    list, page, get, create, update, remove, snapshot, importSnapshot, overview, reports, revision,
  };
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
