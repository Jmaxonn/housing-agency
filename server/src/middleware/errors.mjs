import { AgencyError } from 'housing-agency';

const statuses = new Map([
  ['NOT_FOUND', 404],
  ['INVALID_DATA', 400],
  ['INVALID_REFERENCE', 422],
  ['LINKED_RECORDS', 409],
  ['SALE_CONFLICT', 409],
  ['RENT_CONFLICT', 409],
  ['NOT_EMPTY', 409],
  ['DB_UNAVAILABLE', 503],
]);

export function fail(res, status, code, message, field) {
  return res.status(status).json({ error: { code, message, field } });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof AgencyError && statuses.has(error.code)) {
    return fail(res, statuses.get(error.code), error.code, error.message, error.field);
  }
  if (error.type === 'entity.too.large') {
    return fail(res, 413, 'BODY_TOO_LARGE', 'Превышен допустимый размер запроса.');
  }
  if (error.type === 'entity.parse.failed') {
    return fail(res, 400, 'INVALID_JSON', 'Проверьте синтаксис JSON.');
  }
  if (error.status === 415) {
    return fail(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Передайте JSON в кодировке UTF-8 без сжатия.');
  }
  if (error.status === 400) {
    return fail(res, 400, 'BAD_REQUEST', 'Некорректный запрос.');
  }
  // Тела запросов могут содержать контакты клиентов.
  console.error('Ошибка API', req.method, req.route?.path, error.name, error.code);
  return fail(res, 500, 'INTERNAL_ERROR', 'Не удалось обработать запрос.');
}
