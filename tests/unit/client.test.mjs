import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareEdits, display, initialValues, rubles, saleBlocked, validate } from '../../client/src/registry.ts';

test('Аренда на один день допустима, для отменённой можно не указывать конец', () => {
  const lease = { kind: 'Аренда', date: '2026-12-21', status: 'Завершена' };
  assert.ok(validate(lease).endDate);
  assert.ok(validate({ ...lease, endDate: '2026-12-20' }).endDate);
  assert.deepEqual(validate({ ...lease, endDate: lease.date }), {});
  assert.deepEqual(validate({ ...lease, status: 'Отменена', endDate: '' }), {});
  assert.equal(display({ id: 1, home: 2, name: 'Покупатель' }, 'owner'), 'Не указан');
});

test('Интерфейс — адрес квартиры и выбор объекта для продажи', () => {
  const row = { id: 8, kind: 'Квартира', address: 'Мира, 5', apartment: 12, saleStatus: 'В резерве' };
  assert.equal(display(row, 'address'), 'Мира, 5, кв. 12');
  assert.equal(display(row, 'home'), 'Мира, 5, кв. 12');
  assert.ok(validate({ kind: 'Комната' }).apartment);
  assert.deepEqual(validate({ kind: 'Дом', apartment: '' }), {});
  assert.equal(initialValues('properties', row).apartment, '12');
  assert.equal(initialValues('properties', row).saleStatus, undefined);
  assert.equal(saleBlocked(row), true);
  assert.equal(saleBlocked(row, { home: 8, kind: 'Продажа', status: 'Планируется' }), false);
  assert.equal(saleBlocked(row, { home: 8, kind: 'Продажа', status: 'Отменена' }), true);
});
import { reportOrders, sortReports } from '../../client/src/reportSort.ts';

test('Отчёты — восемь сортировок, точные суммы и новые даты при равенстве', () => {
  const rows = [
    { date: '2026-03-09', kind: 'Продажа', count: 2, kopecks: '9007199254740993' },
    { date: '2026-03-10', kind: 'Аренда', count: 12, kopecks: '9007199254740992' },
    { date: '2025-12-10', kind: 'Аренда', count: 2, kopecks: '99' },
  ];
  const expected = {
    date: [[1, 0, 2], [2, 0, 1]],
    kopecks: [[0, 1, 2], [2, 1, 0]],
    count: [[1, 0, 2], [0, 2, 1]],
    kind: [[0, 1, 2], [1, 2, 0]],
  };
  const initial = structuredClone(rows);
  for (const order of reportOrders) {
    const indices = sortReports(rows, order).map(row => rows.indexOf(row));
    assert.deepEqual(indices, expected[order.field][order.direction === 'descending' ? 0 : 1], order.label);
  }
  assert.deepEqual(rows, initial);
});

test('Интерфейс — границы цены, площади, даты и переход из отчёта', () => {
  assert.deepEqual(validate({ date: '2028-02-29', price: '9999999999,99', area: '90071992547409.91' }), {});
  assert.deepEqual(Object.keys(validate({ date: '2027-02-29', total: '10000000000', area: '90071992547409.92' })),
    ['date', 'total', 'area']);
  const date = '2026-12-11';
  assert.equal(initialValues('operations', undefined, { from: date, to: date }).date, date);
});

test('Интерфейс — объединение правок не подменяет спорные поля и не меняет черновик', () => {
  const original = { name: 'Иван', email: 'old@test.ru', phone: '80000000000', kind: 'Продавец' };
  const draft = { ...original, name: 'Иванов', phone: '81111111111', kind: 'Покупатель' };
  const server = { ...original, name: 'Иван И.', email: '', kind: 'Покупатель' };
  const result = compareEdits(original, draft, server);
  assert.deepEqual(result.changes, ['name', 'email']);
  assert.deepEqual(result.conflicts, ['name']);
  assert.deepEqual(result.merged, { ...draft, email: '' });
  assert.equal(draft.email, original.email);
});

test('Интерфейс — форма отправляет только редактируемые поля, без ID и присоединённых данных', () => {
  const values = initialValues('operations', {
    id: 8, home: 3, client: 2, address: 'ул. Фрунзе', name: 'Павел',
    date: '2026-12-10', endDate: '2027-01-09', kind: 'Аренда', total: 25000.15, status: 'Завершена',
  });
  assert.deepEqual(values, { home: '3', client: '2', kind: 'Аренда', date: '2026-12-10',
    total: '25000.15', endDate: '2027-01-09', status: 'Завершена' });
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
