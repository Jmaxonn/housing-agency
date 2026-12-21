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
    let apartment = null;
    if (type_code !== 'house') {
      const number = String(value.apartment ?? '').trim();
      if (!/^[1-9]\d{0,5}$/.test(number)) invalid('apartment', 'Укажите номер квартиры от 1 до 999999.');
      apartment = Number(number);
    }
    return {
      address: required(value.address, 'address', 250),
      apartment_no: apartment,
      owner_id: value.owner == null || value.owner === '' ? null : identifier(value.owner, 'owner'),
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
  const date = calendarDate(value.date);
  const status = choice(dictionaries[3], value.status === undefined ? 'Планируется' : value.status, 'status');
  let end = null;
  if (type_code === 'rent' && (value.endDate || status !== 'cancelled')) {
    if (!value.endDate) invalid('endDate', 'Укажите последний день аренды.');
    end = calendarDate(value.endDate, 'endDate');
    if (end < date) invalid('endDate', 'Последний день аренды не может быть раньше начала.');
  }
  return {
    property_id: identifier(value.home, 'home'),
    client_id: identifier(value.client, 'client'),
    owner_id: value.owner ? identifier(value.owner, 'owner') : null,
    type_code,
    status_code: status,
    operation_date: date, rent_end: end,
    amount_kopecks: scaled(value.total, 'total'),
  };
}

export function toCard(index, row, labels) {
  const base = { id: row.id, kind: labels[index].get(row.type_code) };
  if (index === Registry.PROPERTIES) {
    return {
      ...base, address: row.address, area: decimal(row.area_centi_m2, 'area'),
      ...(row.apartment_no == null ? {} : { apartment: row.apartment_no }),
      purpose: row.purpose,
      ...(row.purpose === 'Продажа' ? { saleStatus: row.sale_status } : {}),
      owner: row.current_owner_id, ownerName: row.owner_name,
      ...(row.purpose === 'Аренда' ? { rentStatus: row.rent_status, occupiedThrough: row.occupied_through } : {}),
      ...(row.sales_count > 1 ? { saleConflict: true } : {}),
      price: decimal(row.offer_price_kopecks, 'price'),
    };
  }
  if (index === Registry.CLIENTS) {
    return { ...base, name: row.full_name, phone: row.phone, email: row.email ?? '' };
  }
  return {
    ...base, home: row.property_id, client: row.client_id, date: row.operation_date,
    owner: row.owner_id, ownerName: row.owner_name,
    ...(row.type_code === 'rent' ? { endDate: row.rent_end } : {}),
    status: row.status_name, total: decimal(row.amount_kopecks, 'total'),
    address: row.address, name: row.full_name,
  };
}
