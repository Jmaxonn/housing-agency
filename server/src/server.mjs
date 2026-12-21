import { mkdirSync } from 'node:fs';
import { createServer } from 'node:https';
import { officeSettings } from './middleware/office.mjs';
import { dirname } from 'node:path';
import { databasePath, openEmployees } from './employees.mjs';
import { openAgency } from 'housing-agency';
import { createApp } from './app.mjs';

function main() {
  const office = officeSettings(process.env);
  const host = office?.host ?? '127.0.0.1';
  const port = office?.port ?? process.env.PORT ?? '3000';
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw Error('PORT должен быть целым числом от 1 до 65535.');
  }
  const filename = databasePath();
  mkdirSync(dirname(filename), { recursive: true });
  const db = openAgency(filename);
  const employees = openEmployees(filename);
  if (employees.empty()) {
    const suffix = filename === databasePath(true) ? ' --demo' : '';
    console.warn('Добавьте сотрудника командой npm run employee -- add логин' + suffix);
  }
  const app = createApp(db, employees, office);
  const server = office ? createServer(office.tls, app).listen(port, host) : app.listen(Number(port), host);
  server.once('listening', () => {
    const origin = office?.url.origin ?? `http://${host}:${server.address().port}`;
    console.log(`Жилищное агентство — ${origin}/`);
  });
  server.once('error', error => {
    console.error(error.code === 'EADDRINUSE' ? `Порт ${port} уже занят.` : 'Ошибка запуска HTTP-сервера.');
    process.exitCode = 1;
  });
  let closing = false;
  function shutdown() {
    if (closing) return;
    closing = true;
    server.close();
    const timer = setTimeout(() => server.closeAllConnections(), 5000);
    timer.unref();
  }
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  server.once('close', () => { employees.close(); db.close(); });
  server.once('error', shutdown);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
