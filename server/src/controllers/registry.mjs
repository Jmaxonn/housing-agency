import { listParams } from '../middleware/validation.mjs';

export function registryController(db, registry) {
  return {
    list(req, res) {
      const { filters, pagination } = listParams(req.query);
      res.json(db.page(registry, filters, pagination));
    },

    get(req, res) {
      res.json(db.get(registry, req.params.id));
    },

    create(req, res) {
      const id = db.create(registry, null, req.body);
      res.location(`${req.baseUrl}/${id}`).status(201).json(db.get(registry, id));
    },

    replace(req, res) {
      const id = db.update(registry, req.params.id, req.body);
      res.json(db.get(registry, id));
    },

    remove(req, res) {
      db.remove(registry, req.params.id);
      res.status(204).end();
    },
  };
}
