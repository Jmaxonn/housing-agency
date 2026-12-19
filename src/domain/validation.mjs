import { invalid } from './errors.mjs';

export function identifier(value, field = 'id') {
  if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) value = Number(value);
  if (!Number.isSafeInteger(value) || value < 1) invalid(field, 'Укажите положительный целый номер.');
  return value;
}

export function clean(value, field) {
  if (typeof value !== 'string' || value.includes('\0')) invalid(field, 'Укажите текстовое значение.');
  return value.trim();
}

export function required(value, field, limit) {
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

export function choice(lookup, value, field) {
  const code = lookup.get(clean(value, field));
  if (!code) invalid(field, 'Выберите значение из списка.');
  return code;
}

export function normalizePhone(value) {
  const phone = clean(value, 'phone').replace(/[ ()-]/g, '');
  if (!/^\+?\d{10,15}$/.test(phone)) invalid('phone', 'Введите от 10 до 15 цифр.');
  return phone;
}

export function normalizeEmail(value) {
  const email = clean(value ?? '', 'email');
  if (email && !/^[^@\s]+@[^@\s]+$/.test(email)) invalid('email', 'Проверьте электронную почту.');
  return email || null;
}
