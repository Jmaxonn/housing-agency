import { AgencyError, invalid } from '../domain/errors.mjs';
import { Registry } from '../domain/registries.mjs';
import { calendarDate, identifier } from '../domain/validation.mjs';
import { asAgencyError, connect, transaction } from './connection.mjs';
import { filters } from './filters.mjs';
import { record, tableFor, tables, toCard } from './records.mjs';

const sources = ['v_listings', 'clients', 'v_operation_register'];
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

  function rentalConflict(home, from, to, exclude) {
    const start = calendarDate(from, 'date');
    const end = calendarDate(to, 'endDate');
    if (end < start) invalid('endDate', 'Проверьте период аренды.');
    return db.prepare(`SELECT id, operation_date AS date, rent_end AS endDate FROM v_rentals
      WHERE property_id=? AND operation_date<=? AND last_day>=? AND id<>?
      ORDER BY operation_date, id LIMIT 1`)
      .get(identifier(home, 'home'), end, start, exclude == null ? 0 : identifier(exclude)) ?? null;
  }

  function setParties(data, previous) {
    const property = db.prepare('SELECT owner_id, sale_status FROM v_listings WHERE id=?').get(data.property_id);
    if (!property) throw new AgencyError('INVALID_REFERENCE', 'Выберите существующий объект.', 'home');
    const same = previous && previous.property_id === data.property_id && previous.type_code === data.type_code;
    const historical = same && (previous.status_code === 'completed' || data.status_code === 'cancelled');
    if (data.type_code === 'rent' && property.sale_status === 'Продан' && !historical) {
      invalid('home', 'Объект уже продан. Выберите объект для аренды.');
    }
    const owner = historical ? previous.owner_id || data.owner_id : property.owner_id;
    if (!owner) {
      if (same && data.status_code === 'cancelled' && !previous.owner_id) { data.owner_id = null; return; }
      if (historical) invalid('owner', 'Укажите владельца на дату сделки.');
      invalid('home', 'Сначала укажите владельца в карточке недвижимости.');
    } else {
      if (data.owner_id && data.owner_id !== owner) invalid('home', 'Владелец изменился. Выберите объект заново.');
      data.owner_id = owner;
    }
    if (data.owner_id === data.client_id) invalid('client', 'Выберите другого клиента. Владелец не может быть второй стороной сделки.');
  }

  function writeCard(index, data, write) {
    try {
      return write();
    } catch (error) {
      if (error.errcode === 1811) {
        switch (error.message) {
          case 'invalid listing owner': return invalid('owner', 'Владельцем может быть продавец или арендодатель.');
          case 'owner locked': return invalid('owner', 'Нельзя менять владельца при действующей сделке или брони.');
          case 'role locked': return invalid('kind', 'Сначала проверьте объекты и действующие сделки клиента. Тип клиента связан с их назначением.');
          case 'wrong listing': return invalid('home', data.type_code === 'rent'
            ? 'Для аренды выберите объект арендодателя без действующей продажи.'
            : 'Для продажи выберите объект продавца без действующей аренды.');
          case 'wrong client': return invalid('client', data.type_code === 'rent'
            ? 'Выберите клиента с типом «Арендатор».' : 'Выберите клиента с типом «Покупатель».');
        }
      }
      if (error.errcode === 1811 && error.message === 'rent overlap') {
        const period = rentalConflict(data.property_id, data.operation_date, data.rent_end, data.id);
        const format = day => day.split('-').reverse().join('.');
        const text = period?.endDate
          ? `Объект занят с ${format(period.date)} по ${format(period.endDate)} включительно. Измените даты.`
          : 'Период пересекается с другой арендой. Уточните её срок в журнале.';
        throw new AgencyError('RENT_CONFLICT', text, 'endDate', error);
      }
      if (index === Registry.PROPERTIES && error.errcode === 787) {
        throw new AgencyError('INVALID_REFERENCE', 'Выберите существующего владельца.', 'owner', error);
      }
      const conflict = error.errcode === 1811 && error.message === 'sale already exists';
      if (index === Registry.OPERATIONS && (error.errcode === 787 || conflict)) {
        if (!db.prepare('SELECT 1 FROM properties WHERE id = ?').get(data.property_id)) {
          throw new AgencyError('INVALID_REFERENCE', 'Объект не найден. Выберите другой объект.', 'home', error);
        }
        if (!db.prepare('SELECT 1 FROM clients WHERE id = ?').get(data.client_id)) {
          throw new AgencyError('INVALID_REFERENCE', 'Клиент не найден. Выберите другого клиента.', 'client', error);
        }
          if (data.owner_id && !db.prepare('SELECT 1 FROM clients WHERE id = ?').get(data.owner_id)) {
            throw new AgencyError('INVALID_REFERENCE', 'Владелец не найден.', 'owner', error);
          }
        if (conflict) {
          const sold = db.prepare("SELECT 1 FROM v_active_sales WHERE property_id=? AND status_code='completed' AND id<>?")
            .get(data.property_id, data.id ?? 0);
          throw new AgencyError('SALE_CONFLICT', sold
            ? 'Объект уже продан. Выберите другой объект.'
            : 'Объект в резерве. Завершите или отмените запланированную продажу в журнале.', 'home', error);
        }
      }
      throw error;
    }
  }

  function create(index, id, fields) {
    const table = tableFor(index);
    if (id != null) invalid('id', 'Номер новой записи назначается автоматически.');
    const data = record(index, fields, codes);
    if (index !== Registry.OPERATIONS) return writeCard(index, data, () => insert(db, table, data));
    return transaction(db, () => {
      setParties(data);
      return writeCard(index, data, () => insert(db, table, data));
    });
  }

  function update(index, id, fields) {
    const table = tableFor(index);
    const key = identifier(id);
    if (index === Registry.OPERATIONS && fields?.status === undefined) invalid('status', 'Укажите статус операции.');
    const data = record(index, fields, codes);
    if (fields.id !== undefined && identifier(fields.id) !== key) invalid('id', 'Номер записи изменить нельзя.');
    return transaction(db, () => {
      if (index === Registry.OPERATIONS) {
        const previous = db.prepare('SELECT * FROM operations WHERE id=?').get(key);
        if (!previous) missing();
        setParties(data, previous);
      }
      if (index === Registry.PROPERTIES) {
        const current = get(index, key);
        if (current.saleStatus === 'Продан' || !Object.hasOwn(fields, 'owner')) delete data.owner_id;
      }
      const assignments = Object.keys(data).map(name => name + ' = ?').join(', ');
      const result = writeCard(index, { ...data, id: key }, () =>
        db.prepare(`UPDATE ${table} SET ${assignments} WHERE id = ?`).run(...Object.values(data), key));
      if (!result.changes) missing();
      return key;
    });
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
        throw new AgencyError('LINKED_RECORDS', 'Удаление недоступно. Проверьте связанные объекты и операции.', undefined, error);
      }
      throw error;
    }
  }

  function snapshot() {
    return transaction(db, () => {
      const rows = tables.map((_, index) => list(index));
      const owners = new Map(db.prepare('SELECT id, owner_id FROM properties').all().map(r => [r.id, r.owner_id]));
      rows[0] = rows[0].map(({ purpose, saleStatus, saleConflict, ownerName, rentStatus, occupiedThrough, ...item }) =>
        ({ ...item, owner: owners.get(item.id) }));
      rows[2] = rows[2].map(({ address, name, ownerName, ...item }) => item).sort((a, b) => a.id - b.id);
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
      const counts = [];
      for (const index of [Registry.CLIENTS, Registry.PROPERTIES, Registry.OPERATIONS]) {
        const table = tables[index];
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
        counts[index] = rows.length;
      }
      return counts;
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
    const { day } = db.prepare("SELECT date('now','localtime') AS day").get();
    return `${day}:${changes}:${db.prepare('PRAGMA data_version').get().data_version}`;
  }

  const methods = {
    list, page, get, create, update, remove, snapshot, importSnapshot, overview, reports, revision, rentalConflict,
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
