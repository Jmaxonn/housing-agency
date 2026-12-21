import { databasePath, openEmployees } from '../server/src/employees.mjs';

const args = process.argv.slice(2);
const demo = args.includes('--demo');
const [action, login, extra] = args.filter(value => value !== '--demo');
let employees;
try {
  if (!login || extra) throw Error('Использование — npm run employee -- add|reset|disable логин [--demo]');
  employees = openEmployees(databasePath(demo));
  const result = await employees.manage(action, login);
  console.log(demo ? 'Жилищное агентство — демоверсия' : 'Жилищное агентство — рабочая база');
  console.log('Логин — ' + result.login);
  console.log(result.password ? 'Пароль — ' + result.password : 'Доступ отключён');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  employees?.close();
}
