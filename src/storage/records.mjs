import { invalid } from '../domain/errors.mjs';
import { Registry } from '../domain/registries.mjs';
import {
  calendarDate, choice, decimal, identifier, normalizeEmail, normalizePhone, required, scaled,
} from '../domain/validation.mjs';

export const tables = Object.freeze(['properties', 'clients', 'operations']);

export function tableFor(index) {
  if (!Number.isInteger(index) || !tables[index]) invalid('registry', 'Выберите реестр.');
  return tables[index];
}

export function record(index, value, dictionaries) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('record', 'Укажите поля записи.');
  const type_code = choice(dictionaries[index], value.kind, 'kind');
  if (index === Registry.PROPERTIES) {
    return {
      address: required(value.address, 'address', 250),
      type_code,
      area_centi_m2: scaled(value.area, 'area'),
      offer_price_kopecks: scaled(value.price, 'price'),
    };
  }
  if (index === Registry.CLIENTS) {
    return {
      full_name: required(value.name, 'name', 150),
      type_code,
      phone: normalizePhone(value.phone),
      email: normalizeEmail(value.email),
    };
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

export function toCard(index, row, labels) {
  const base = { id: row.id, kind: labels[index].get(row.type_code) };
  if (index === Registry.PROPERTIES) {
    return {
      ...base, address: row.address, area: decimal(row.area_centi_m2, 'area'),
      price: decimal(row.offer_price_kopecks, 'price'),
    };
  }
  if (index === Registry.CLIENTS) {
    return { ...base, name: row.full_name, phone: row.phone, email: row.email ?? '' };
  }
  return {
    ...base, home: row.property_id, client: row.client_id, date: row.operation_date,
    status: row.status_name, total: decimal(row.amount_kopecks, 'total'),
    address: row.address, name: row.full_name,
  };
}
