import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request } from 'node:https';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { openAgency } from 'housing-agency';
import { officeSettings } from '../../server/src/middleware/office.mjs';
import { createApp } from '../../server/src/app.mjs';

test('Офисы — для сетевого доступа обязательны HTTPS и настройки доступа', () => {
  assert.equal(officeSettings({}), undefined);
  assert.throws(() => officeSettings({ OFFICE_ORIGIN: 'http://office.test' }), /HTTPS/);
  assert.throws(() => officeSettings({ OFFICE_ORIGIN: 'https://office.test' }), /TLS_CERT_FILE/);
});

test('Офисы — доступ к одному серверу по HTTPS, проверка пароля, источника и версии', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agency-https-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const password = randomUUID();
  const env = {
    OFFICE_ORIGIN: 'https://office.test', TLS_KEY_FILE: join(dir, 'key.pem'),
    TLS_CERT_FILE: join(dir, 'cert.pem'), OFFICE_PASSWORD_FILE: join(dir, 'password'),
  };
  writeFileSync(env.OFFICE_PASSWORD_FILE, password);
  const cert = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=office.test', '-addext', 'subjectAltName=DNS:office.test',
    '-keyout', env.TLS_KEY_FILE, '-out', env.TLS_CERT_FILE]);
  if (cert.error?.code === 'ENOENT') return t.skip('Для временного сертификата нужен OpenSSL');
  assert.equal(cert.status, 0, cert.stderr?.toString());
  const office = officeSettings(env);
  const db = openAgency(':memory:');
  const server = createServer(office.tls, createApp(db, office)).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });
  async function send(method, path, status, headers = {}, body) {
    const req = request({
      hostname: '127.0.0.1', port: server.address().port, servername: 'office.test',
      ca: office.tls.cert, agent: false, method, path,
      headers: { Host: 'office.test', Origin: env.OFFICE_ORIGIN, 'Content-Type': 'application/json',
        Authorization: 'Basic ' + Buffer.from('office:' + password).toString('base64'), ...headers },
    });
    req.end(JSON.stringify(body));
    const [res] = await once(req, 'response');
    let text = '';
    for await (const chunk of res) text += chunk;
    assert.equal(res.statusCode, status, method + ' ' + path + ' ' + text.slice(0, 100));
    return { headers: res.headers, data: text && JSON.parse(text) };
  }
  await send('GET', '/', 401, { Authorization: '' });
  await send('GET', '/api/overview', 401, { Authorization: 'Basic wrong' });
  await send('GET', '/api/overview', 403, { Origin: 'https://other.test' });
  await send('GET', '/api/overview', 403, { Host: 'other.test' });
  await send('POST', '/api/demo', 404, {}, { confirm: 'demo' });
  assert.equal((await send('GET', '/api/revision', 200)).data.demoAllowed, false);
  await send('POST', '/api/properties', 201, {}, { address: 'Мира, 1', kind: 'Дом', price: 5000000, area: 80 });
  const path = '/api/properties/1';
  const card = await send('GET', path, 200);
  assert.equal(card.data.address, 'Мира, 1');
  await send('DELETE', path, 428);
  await send('DELETE', path, 204, { 'If-Match': card.headers.etag });
});
