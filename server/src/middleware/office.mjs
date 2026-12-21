import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fail } from './errors.mjs';

export function officeSettings(env) {
  if (!env.OFFICE_ORIGIN) return;
  const url = new URL(env.OFFICE_ORIGIN);
  if (url.protocol !== 'https:' || url.href !== url.origin + '/' || url.username || url.password) {
    throw Error('OFFICE_ORIGIN должен содержать HTTPS-адрес сервера без пути и пароля.');
  }
  if (!env.TLS_CERT_FILE || !env.TLS_KEY_FILE || !env.OFFICE_PASSWORD_FILE) {
    throw Error('Укажите TLS_CERT_FILE, TLS_KEY_FILE и OFFICE_PASSWORD_FILE.');
  }
  const password = readFileSync(env.OFFICE_PASSWORD_FILE, 'utf8').trim();
  if (!/^[!-~]{16,128}$/.test(password)) {
    throw Error('Пароль офиса должен содержать от 16 до 128 печатных ASCII-символов без пробелов.');
  }
  return {
    url, password, host: env.OFFICE_BIND || url.hostname, port: Number(url.port || 443),
    tls: { cert: readFileSync(env.TLS_CERT_FILE), key: readFileSync(env.TLS_KEY_FILE) },
  };
}

export function officeAccess({ url, password }) {
  const credential = Buffer.from('Basic ' + Buffer.from('office:' + password).toString('base64'));
  return (req, res, next) => {
    const origin = req.get('origin');
    if (!req.secure || req.get('host')?.toLowerCase() !== url.host ||
        (origin !== undefined && origin !== url.origin) || req.get('sec-fetch-site') === 'cross-site') {
      return fail(res, 403, 'FORBIDDEN', 'Используйте HTTPS-адрес агентства.');
    }
    const header = Buffer.from(req.get('authorization') || '');
    if (header.length !== credential.length || !timingSafeEqual(header, credential)) {
      res.set('WWW-Authenticate', 'Basic realm="Housing Agency"');
      return fail(res, 401, 'UNAUTHORIZED', 'Введите логин и пароль агентства.');
    }
    next();
  };
}
