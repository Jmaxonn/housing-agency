import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openAgency } from 'housing-agency';
import { createApp } from './app.mjs';

const host = '127.0.0.1';
const defaultFile = fileURLToPath(new URL('../../data/housing-agency.sqlite3', import.meta.url));

function main() {
  const port = process.env.PORT ?? '3000';
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw Error('PORT должен быть целым числом от 1 до 65535.');
  }
  const filename = resolve(process.env.DB_PATH || defaultFile);
  mkdirSync(dirname(filename), { recursive: true });
  const db = openAgency(filename);
  const app = createApp(db);
  const server = app.listen(Number(port), host);
  server.once('listening', () => {
    console.log(`API готово — http://${host}:${server.address().port}/api/health`);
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
  server.once('close', () => db.close());
  server.once('error', shutdown);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
