import type { Dictionaries, Fields, RecordRow, Registry } from './api';

export const config = {
  properties: {
    title: 'Недвижимость', item: 'Объект', create: 'Новый объект', action: 'Добавить объект',
    search: 'Поиск по адресу', fields: ['address', 'kind', 'area', 'price'],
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
  status: 'Статус', total: 'Сумма',
};

export function label(registry: Registry, field: string) {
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

export function display(row: RecordRow, field: string): string {
  const value = row[field as keyof RecordRow];
  if (field === 'home') return row.address ?? '—';
  if (field === 'client') return row.name ?? '—';
  if (field === 'date') return row.date!.split('-').reverse().join('.');
  if (field === 'price' || field === 'total') return Number(value).toLocaleString('ru-RU') + ' ₽';
  if (field === 'area') return (typeof value === 'string' ? value.replace('.', ',') : Number(value).toLocaleString('ru-RU')) + ' м²';
  if (field === 'phone') return String(value).replace(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/, '+7 ($1) $2-$3-$4');
  return String(value || '—');
}

export function initialValues(section: Registry, row?: RecordRow, filters: Fields = {}) {
  const values: Fields = {};
  for (const key of config[section].fields) {
    const initial = key === 'date' ? localDate() : key === 'status' ? 'Планируется' : '';
    values[key] = String(row?.[key as keyof RecordRow] ?? (filters[key] || initial));
  }
  return values;
}

export function validate(data: Fields) {
  const errors: Fields = {};
  for (const [field, raw] of Object.entries(data)) {
    const value = raw.trim();
    if (!value && field !== 'email') errors[field] = 'Заполните поле';
    else if (field === 'phone' && !/^\+?\d{10,15}$/.test(value.replace(/[ ()-]/g, ''))) {
      errors[field] = 'Введите от 10 до 15 цифр';
    } else if (field === 'email' && value && !/^[^@\s]+@[^@\s]+$/.test(value)) {
      errors[field] = 'Укажите адрес вида name@example.ru';
    } else if (field === 'name' || field === 'address') {
      const max = field === 'name' ? 150 : 250;
      if ([...value].length > max) errors[field] = `Максимум ${max} символов`;
    } else if (['area', 'price', 'total'].includes(field)) {
      if (!/^\d+([.,]\d{1,2})?$/.test(value) || Number(value.replace(',', '.')) <= 0) {
        errors[field] = 'Введите положительное число, до двух знаков после запятой';
      }
    }
  }
  return errors;
}
