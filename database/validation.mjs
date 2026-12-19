import { AgencyError } from './connection.mjs';

export const tables = ['properties', 'clients', 'operations'];

export function invalid(field, message) {
  throw new AgencyError('INVALID_DATA', message, field);
}

export function tableFor(index) {
  if (!Number.isInteger(index) || !tables[index]) invalid('registry', 'Выберите реестр.');
  return tables[index];
}

export function identifier(value, field = 'id') {
  if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) value = Number(value);
  if (!Number.isSafeInteger(value) || value < 1) invalid(field, 'Укажите положительный целый номер.');
  return value;
}

function clean(value, field) {
  if (typeof value !== 'string' || value.includes('\0')) invalid(field, 'Укажите текстовое значение.');
  return value.trim();
}

function required(value, field, limit) {
  const text = clean(value, field);
  if (!text || [...text].length > limit) invalid(field, `Введите от 1 до ${limit} символов.`);
  return text;
}

export function scaled(value, field) {
  if (typeof value !== 'string' && typeof value !== 'number') invalid(field, 'Введите число.');
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(String(value).trim());
  if (!match) invalid(field, 'Введите положительное число с точностью до сотых.');
  // Собираем целое из цифр, чтобы 1,15 не потеряло копейку при умножении.
  const units = Number(match[1] + (match[2] ?? '').padEnd(2, '0'));
  const max = field === 'area' ? Number.MAX_SAFE_INTEGER : 999999999999;
  if (!Number.isSafeInteger(units) || units < 1 || units > max) {
    invalid(field, 'Значение вне допустимого диапазона.');
  }
  return units;
}

export function decimal(units, field) {
  const digits = String(units).padStart(3, '0');
  const text = digits.slice(0, -2) + '.' + digits.slice(-2);
  const number = Number(text);
  // При очень большой площади JSON-число уже не способно различить соседние сотые.
  return number.toFixed(2) === text && scaled(number, field) === units ? number : text;
}

export function calendarDate(value, field = 'date') {
  const date = clean(value, field);
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || date.startsWith('0000') ||
      !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
    invalid(field, 'Укажите существующую дату в формате ГГГГ-ММ-ДД.');
  }
  return date;
}

function choice(lookup, value, field) {
  const code = lookup.get(clean(value, field));
  if (!code) invalid(field, 'Выберите значение из списка.');
  return code;
}

export function record(index, value, dictionaries) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('record', 'Укажите поля записи.');
  const type_code = choice(dictionaries[index], value.kind, 'kind');
  if (index === 0) {
    return {
      address: required(value.address, 'address', 250),
      type_code,
      area_centi_m2: scaled(value.area, 'area'),
      offer_price_kopecks: scaled(value.price, 'price'),
    };
  }
  if (index === 1) {
    const phone = clean(value.phone, 'phone').replace(/[ ()-]/g, '');
    if (!/^\+?\d{10,15}$/.test(phone)) invalid('phone', 'Введите от 10 до 15 цифр.');
    const email = clean(value.email ?? '', 'email');
    if (email && !/^[^@\s]+@[^@\s]+$/.test(email)) invalid('email', 'Проверьте электронную почту.');
    return { full_name: required(value.name, 'name', 150), type_code, phone, email: email || null };
  }
  return {
    property_id: identifier(value.home, 'home'),
    client_id: identifier(value.client, 'client'),
    type_code,
    status_code: choice(dictionaries[3], value.status === undefined ? 'Планируется' : value.status, 'status'),
    operation_date: calendarDate(value.date),
    amount_kopecks: scaled(value.total, 'total'),
  };
}

export function filters(index, query, dictionaries) {
  if (!query || typeof query !== 'object' || Array.isArray(query)) invalid('query', 'Проверьте параметры поиска.');
  const conditions = [];
  const values = [];
  const fields = index === 2 ? ['search', 'kind', 'home', 'client', 'status', 'from', 'to'] : ['search', 'kind'];
  const dateRange = {};
  for (const [field, value] of Object.entries(query)) {
    if (!fields.includes(field)) invalid(field, 'Неизвестный фильтр.');
    if (value === '' || value === undefined) continue;
    if (field === 'search') {
      const term = clean(value, field).toLowerCase();
      if (!term) continue;
      const columns = [['address'], ['full_name', 'phone'], ['address', 'full_name']][index];
      conditions.push('(' + columns.map(column => `contains_ci(${column}, ?)`).join(' OR ') + ')');
      for (const column of columns) {
        const digits = term.replace(/[ ()-]/g, '');
        values.push(column === 'phone' && digits ? digits : term);
      }
    } else if (field === 'kind' || field === 'status') {
      conditions.push(field === 'kind' ? 'type_code = ?' : 'status_code = ?');
      values.push(choice(dictionaries[field === 'kind' ? index : 3], value, field));
    } else if (field === 'home' || field === 'client') {
      conditions.push(field === 'home' ? 'property_id = ?' : 'client_id = ?');
      values.push(identifier(value, field));
    } else {
      dateRange[field] = calendarDate(value, field);
      conditions.push(field === 'from' ? 'operation_date >= ?' : 'operation_date <= ?');
      values.push(dateRange[field]);
    }
  }
  if (dateRange.from > dateRange.to) invalid('from', 'Начальная дата позже конечной.');
  return { where: conditions.length ? ' WHERE ' + conditions.join(' AND ') : '', values };
}
