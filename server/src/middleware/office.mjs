import { readFileSync } from 'node:fs';
import { fail } from './errors.mjs';

export function officeSettings(env) {
  if (!env.OFFICE_ORIGIN) return;
  const url = new URL(env.OFFICE_ORIGIN);
  if (url.protocol !== 'https:' || url.href !== url.origin + '/' || url.username || url.password) {
    throw Error('OFFICE_ORIGIN должен содержать HTTPS-адрес сервера без пути и пароля.');
  }
  if (!env.TLS_CERT_FILE || !env.TLS_KEY_FILE) {
    throw Error('Укажите TLS_CERT_FILE и TLS_KEY_FILE.');
  }
  return {
    url, host: env.OFFICE_BIND || url.hostname, port: Number(url.port || 443),
    tls: { cert: readFileSync(env.TLS_CERT_FILE), key: readFileSync(env.TLS_KEY_FILE) },
  };
}

export function officeAccess({ url }) {
  return (req, res, next) => {
    const origin = req.get('origin');
    if (!req.secure || req.get('host')?.toLowerCase() !== url.host ||
        (origin !== undefined && origin !== url.origin) || req.get('sec-fetch-site') === 'cross-site') {
      return fail(res, 403, 'FORBIDDEN', 'Используйте HTTPS-адрес агентства.');
    }
    next();
  };
}
