import { createHash } from 'node:crypto';
import { fail } from '../middleware/errors.mjs';
import { listParams } from '../middleware/validation.mjs';

function tag(row) {
  return '"' + createHash('sha256').update(JSON.stringify(row)).digest('base64url') + '"';
}

export function registryController(db, registry) {
  // Один процесс обслуживает БД. Между проверкой и записью нет асинхронных вызовов.
  function current(req, res) {
    const expected = req.get('If-Match');
    if (!expected && !req.app.locals.shared) return true;
    if (!expected) {
      fail(res, 428, 'VERSION_REQUIRED', 'Сначала откройте актуальную карточку.');
    } else if (expected !== tag(db.get(registry, req.params.id))) {
      fail(res, 412, 'STALE_RECORD', 'Карточку изменил другой сотрудник. Откройте её заново и проверьте данные.');
    } else return true;
    return false;
  }

  return {
    list(req, res) {
      const { filters, pagination } = listParams(req.query);
      res.json(db.page(registry, filters, pagination));
    },

    get(req, res) {
      const row = db.get(registry, req.params.id);
      res.set('ETag', tag(row)).json(row);
    },

    create(req, res) {
      const id = db.create(registry, null, req.body);
      const row = db.get(registry, id);
      res.location(`${req.baseUrl}/${id}`).set('ETag', tag(row)).status(201).json(row);
    },

    replace(req, res) {
      if (!current(req, res)) return;
      const id = db.update(registry, req.params.id, req.body);
      const row = db.get(registry, id);
      res.set('ETag', tag(row)).json(row);
    },

    remove(req, res) {
      if (!current(req, res)) return;
      db.remove(registry, req.params.id);
      res.status(204).end();
    },
  };
}
