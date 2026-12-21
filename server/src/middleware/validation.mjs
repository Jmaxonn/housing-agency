import { AgencyError } from 'housing-agency';
import { fail } from './errors.mjs';

export function localOnly(req, res, next) {
  const host = req.get('host');
  const origin = req.get('origin');
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host) || req.get('sec-fetch-site') === 'cross-site' ||
      (origin !== undefined && origin !== 'http://' + host)) {
    return fail(res, 403, 'FORBIDDEN', 'Разрешены только локальные запросы с этого адреса.');
  }
  next();
}

export function validateBody(fields) {
  return (req, res, next) => {
    if (!req.is('application/json')) {
      return fail(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Укажите Content-Type application/json.');
    }
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return fail(res, 400, 'INVALID_DATA', 'Передайте объект с полями карточки.');
    }
    for (const key of Object.keys(body)) {
      if (key === 'id' && req.method === 'PUT') continue;
      // PUT может получить всю карточку из GET. Вычисляемые поля не записываются.
      if (req.method === 'PUT' && fields.includes('apartment') &&
          ['purpose', 'saleStatus', 'saleConflict', 'ownerName', 'rentStatus', 'occupiedThrough'].includes(key)) continue;
      if (!fields.includes(key)) {
        return fail(res, 400, 'INVALID_DATA', 'Поле недоступно для записи.', key);
      }
    }
    next();
  };
}

function integer(value, field, min, max) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/.test(value) ||
      Number(value) < min || Number(value) > max) {
    throw new AgencyError('INVALID_DATA', `Укажите целое число от ${min} до ${max}.`, field);
  }
  return Number(value);
}

export function listParams(query) {
  const { limit = '10', offset = '0', ...filters } = query;
  for (const [field, value] of Object.entries(filters)) {
    if (typeof value !== 'string') {
      throw new AgencyError('INVALID_DATA', 'Укажите одно значение фильтра.', field);
    }
  }
  return {
    filters,
    pagination: {
      limit: integer(limit, 'limit', 1, 100),
      offset: integer(offset, 'offset', 0, Number.MAX_SAFE_INTEGER),
    },
  };
}
