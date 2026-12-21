import assert from 'node:assert/strict';
import { openEmployees } from '../../server/src/employees.mjs';

export async function testEmployee(t) {
  const employees = openEmployees(':memory:');
  t.after(() => employees.close());
  const credentials = await employees.manage('add', 'test.staff');
  return { employees, credentials };
}

export async function signIn(base, credentials) {
  const response = await fetch(base + '/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(credentials),
  });
  assert.equal(response.status, 200);
  return response.headers.get('set-cookie').split(';')[0];
}
