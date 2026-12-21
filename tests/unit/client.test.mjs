import { test } from 'node:test';
import assert from 'node:assert/strict';
import { display, initialValues, rubles, validate } from '../../client/src/registry.ts';

test('Интерфейс — форма отправляет только редактируемые поля, без ID и присоединённых данных', () => {
  const values = initialValues('operations', {
    id: 8, home: 3, client: 2, address: 'ул. Фрунзе', name: 'Павел',
    date: '2026-12-10', kind: 'Аренда', total: 25000.15, status: 'Завершена',
  });
  assert.deepEqual(values, { home: '3', client: '2', kind: 'Аренда', date: '2026-12-10',
    total: '25000.15', status: 'Завершена' });
  assert.deepEqual(validate(values), {});
  const fromCard = initialValues('operations', undefined, { home: '2' });
  assert.equal(fromCard.home, '2');
  assert.equal(fromCard.status, 'Планируется');
});

test('Интерфейс — ошибки формы, необязательная почта, запятая и точность', () => {
  assert.deepEqual(validate({ area: '0,01', phone: '+7 (999) 000-00-00', email: '' }), {});
  assert.deepEqual(Object.keys(validate({ price: '0', area: '0.001', address: ' ', phone: '123', email: '@' })),
    ['price', 'area', 'address', 'phone', 'email']);
  assert.ok(validate({ name: 'Я'.repeat(151) }).name);
  assert.ok(validate({ address: 'Я'.repeat(251) }).address);
});

test('Интерфейс — отображение дат, площади, телефона и крупных сумм', () => {
  const row = { id: 1, kind: 'Дом', area: 78.5, date: '2026-11-02', phone: '+79000000001' };
  assert.equal(display(row, 'date'), '02.11.2026');
  assert.equal(display(row, 'area'), '78,5 м²');
  assert.equal(display(row, 'phone'), '+7 (900) 000-00-01');
  assert.equal(rubles('9007199254740993').replace(/\s/g, ''), '90071992547409,93₽');
});
