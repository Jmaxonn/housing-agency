import type { Dictionaries, Fields, RecordRow, Registry } from './api';

export const config = {
  properties: {
    title: 'Недвижимость', item: 'Объект', create: 'Новый объект', action: 'Добавить объект',
    search: 'Адрес или владелец', fields: ['address', 'kind', 'area', 'price', 'purpose', 'listingStatus'],
    dictionary: 'propertyTypes', all: 'Все виды',
    stats: [['total', 'Всего объектов'], ['apartment', 'Квартиры'], ['house', 'Дома'], ['room', 'Комнаты']],
  },
  clients: {
    title: 'Клиенты', item: 'Клиент', create: 'Новый клиент', action: 'Добавить клиента',
    search: 'Поиск по ФИО или телефону', fields: ['name', 'kind', 'phone', 'email'],
    dictionary: 'clientTypes', all: 'Все типы',
    stats: [['total', 'Всего клиентов'], ['buyer', 'Покупатели'], ['seller', 'Продавцы'], ['tenant', 'Арендаторы'], ['landlord', 'Арендодатели']],
  },
  operations: {
    title: 'Операции', item: 'Операция', create: 'Новая операция', action: 'Добавить операцию',
    search: 'Поиск по адресу или ФИО', fields: ['home', 'client', 'kind', 'date', 'status', 'total'],
    dictionary: 'operationTypes', all: 'Все виды',
    stats: [['total', 'Всего операций'], ['sale', 'Продажи'], ['rent', 'Аренда'], ['completed', 'Завершено']],
  },
} as const;

export const labels: Fields = {
  address: 'Адрес', kind: 'Вид', area: 'Площадь', price: 'Цена предложения', name: 'ФИО',
  phone: 'Телефон', email: 'Электронная почта', home: 'Объект', client: 'Клиент', date: 'Дата',
  status: 'Статус', total: 'Сумма', apartment: 'Номер квартиры', saleStatus: 'Статус продажи',
  purpose: 'Назначение', listingStatus: 'Статус', owner: 'Владелец', rentStatus: 'Аренда', endDate: 'Последний день аренды',
};

export const propertyStatuses = ['Доступен', 'В резерве', 'Продан'].map(name => ({ name }));
export const rentStatuses = ['Свободен', 'В резерве', 'Сдан', 'Уточнить срок'].map(name => ({ name }));

export function listingStatuses(purpose?: string) {
  if (purpose === 'Продажа') return propertyStatuses;
  if (purpose === 'Аренда') return rentStatuses;
  return [...propertyStatuses, ...rentStatuses.filter(s => s.name !== 'В резерве')];
}

export function needsApartment(kind: string) {
  return kind === 'Квартира' || kind === 'Комната';
}

export function formFields(section: Registry) {
  if (section === 'properties') return ['kind', 'address', 'apartment', 'owner', 'area', 'price'];
  if (section === 'operations') return ['kind', 'home', 'client', 'date', 'endDate', 'status', 'total'];
  return config.clients.fields;
}

export function saleBlocked(property: RecordRow, original?: RecordRow) {
  if (!property.saleStatus || property.saleStatus === 'Доступен') return false;
  return !(original?.home === property.id && original.kind === 'Продажа' && original.status !== 'Отменена');
}

export function label(registry: Registry, field: string, kind?: string) {
  if (registry === 'operations' && kind) {
    if (field === 'owner') return kind === 'Аренда' ? 'Арендодатель' : 'Продавец';
    if (field === 'client') return kind === 'Аренда' ? 'Арендатор' : 'Покупатель';
    if (field === 'date' && kind === 'Аренда') return 'Начало аренды';
  }
  return registry === 'clients' && field === 'kind' ? 'Тип клиента' : labels[field];
}

export function options(registry: Registry, field: string, lookups: Dictionaries) {
  return lookups[field === 'kind' ? config[registry].dictionary : 'operationStatuses'];
}

export function localDate(d = new Date()) {
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(x => String(x).padStart(2, '0')).join('-');
}

export function rubles(kopecks: string) {
  const value = BigInt(kopecks);
  const fraction = value % 100n;
  return (value / 100n).toLocaleString('ru-RU') + (fraction ? ',' + String(fraction).padStart(2, '0') : '') + ' ₽';
}

export const formatDay = (day: string) => day.split('-').reverse().join('.');

export function display(row: RecordRow, field: string): string {
  const value = row[field as keyof RecordRow];
  if (field === 'address' || field === 'home') {
    if (row.apartment) return row.address + ', кв. ' + row.apartment;
    if (needsApartment(row.kind)) return row.address + ' · кв. не указана';
    return row.address ?? '—';
  }
  if (field === 'listingStatus') return row.saleStatus || row.rentStatus || 'Уточнить владельца';
  if (field === 'client') return row.name ?? '—';
  if (field === 'owner') return row.ownerName || (!row.home && row.name) || 'Не указан';
  if (field === 'date' || field === 'endDate') return value ? formatDay(String(value)) : 'Не указана';
  if (field === 'price' || field === 'total') return Number(value).toLocaleString('ru-RU') + ' ₽';
  if (field === 'area') return (typeof value === 'string' ? value.replace('.', ',') : Number(value).toLocaleString('ru-RU')) + ' м²';
  if (field === 'phone') return String(value).replace(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/, '+7 ($1) $2-$3-$4');
  return String(value || '—');
}

export function initialValues(section: Registry, row?: RecordRow, filters: Fields = {}) {
  const values: Fields = {};
  for (const key of formFields(section)) {
    const initial = key === 'date' ? (filters.from && filters.from === filters.to ? filters.from : localDate())
      : key === 'status' ? 'Планируется' : '';
    values[key] = String(row?.[key as keyof RecordRow] ?? (filters[key] || initial));
  }
  return values;
}

export function validDate(value: string) {
  return /^\d{4}-\d\d-\d\d$/.test(value) && !value.startsWith('0000') &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export function validate(data: Fields) {
  const errors: Fields = {};
  if (needsApartment(data.kind) && !/^[1-9]\d{0,5}$/.test(data.apartment?.trim() ?? '')) {
    errors.apartment = 'Укажите номер квартиры от 1 до 999999';
  }
  for (const [field, raw] of Object.entries(data)) {
    if (field === 'apartment') continue;
    if (field === 'endDate') continue;
    const value = raw.trim();
    if (!value && field !== 'email') errors[field] = 'Заполните поле';
    else if (field === 'date' && !validDate(value)) errors.date = 'Укажите существующую дату';
    else if (field === 'phone' && !/^\+?\d{10,15}$/.test(value.replace(/[ ()-]/g, ''))) {
      errors[field] = 'Введите от 10 до 15 цифр';
    } else if (field === 'email' && value && !/^[^@\s]+@[^@\s]+$/.test(value)) {
      errors[field] = 'Укажите адрес вида name@example.ru';
    } else if (field === 'name' || field === 'address') {
      const max = field === 'name' ? 150 : 250;
      if ([...value].length > max) errors[field] = `Максимум ${max} символов`;
    } else if (['area', 'price', 'total'].includes(field)) {
      const parts = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value);
      const units = parts && Number(parts[1] + (parts[2] ?? '').padEnd(2, '0'));
      if (!units) {
        errors[field] = 'Введите положительное число, до двух знаков после запятой';
      } else if (field === 'area' ? !Number.isSafeInteger(units) : units > 999999999999) {
        errors[field] = field === 'area' ? 'Площадь слишком большая' : 'Максимальная сумма — 9 999 999 999,99 ₽';
      }
    }
  }
  if (data.kind === 'Аренда' && (data.status !== 'Отменена' || data.endDate)) {
    if (!data.endDate || !validDate(data.endDate)) errors.endDate = 'Укажите последний день аренды';
    else if (data.endDate < data.date) errors.endDate = 'Срок аренды не может закончиться раньше начала';
  }
  return errors;
}

// Сопоставляем три версии. Решение сотрудника нужно только при разных правках одного поля.
export function compareEdits(original: Fields, draft: Fields, current: Fields) {
  const merged = { ...draft };
  const changes: string[] = [];
  const conflicts: string[] = [];
  for (const key of Object.keys(original)) {
    if (original[key] === current[key] || current[key] === draft[key]) continue;
    changes.push(key);
    if (draft[key] === original[key]) merged[key] = current[key];
    else conflicts.push(key);
  }
  return { merged, changes, conflicts };
}
