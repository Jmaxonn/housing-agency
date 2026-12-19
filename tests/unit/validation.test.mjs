import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calendarDate, decimal, identifier, normalizeEmail, normalizePhone, scaled } from '../../src/domain/validation.mjs';

test('Копейки и сотые доли метра преобразуются без потери точности', () => {
  for (const [text, units] of [['1,15', 115], ['0.01', 1], ['9.9', 990], ['9999999999.99', 999999999999]]) {
    assert.equal(scaled(text, 'price'), units);
    assert.equal(scaled(decimal(units, 'price'), 'price'), units);
  }
  for (let i = 0; i < 50; i++) {
    const units = Number.MAX_SAFE_INTEGER - i;
    assert.equal(scaled(decimal(units, 'area'), 'area'), units);
  }
});

test('У ошибки ввода есть код и имя поля', () => {
  for (const value of ['1.001', '1e3', '10000000000', '0', '-0.01', true, null]) {
    assert.throws(() => scaled(value, 'total'), { code: 'INVALID_DATA', field: 'total' });
  }
  assert.throws(() => identifier('9007199254740992', 'client'), { code: 'INVALID_DATA', field: 'client' });
});

test('Даты различают обычные и високосные столетия', () => {
  assert.equal(calendarDate('2000-02-29'), '2000-02-29');
  assert.throws(() => calendarDate('2100-02-29'), { field: 'date' });
  assert.throws(() => calendarDate('2026-02-30', 'from'), { field: 'from' });
});

test('Формат телефона и необязательная электронная почта', () => {
  assert.equal(normalizePhone('+7 (900) 100-20-30'), '+79001002030');
  assert.equal(normalizeEmail('  '), null);
  assert.equal(normalizeEmail(' a@b.ru '), 'a@b.ru');
  assert.throws(() => normalizePhone('123-45'), { field: 'phone' });
  assert.throws(() => normalizeEmail('a@@b.ru'), { field: 'email' });
});
