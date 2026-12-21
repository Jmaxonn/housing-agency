import { Router } from 'express';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fail } from '../middleware/errors.mjs';

const example = new URL('../../../examples/prototype.json', import.meta.url);

export function workspaceRoutes(db, shared) {
  const instance = randomUUID();
  const routes = Router();
  routes.get('/overview', (req, res) => res.json(db.overview()));
  routes.get('/reports', (req, res) => res.json({ items: db.reports() }));
  routes.get('/revision', (req, res) => {
    res.json({ version: instance + ':' + db.revision(), demoAllowed: !shared });
  });
  if (shared) return routes;
  routes.post('/demo', (req, res) => {
    if (!req.is('application/json') || req.body?.confirm !== 'demo') {
      return fail(res, 400, 'INVALID_DATA', 'Подтвердите загрузку учебных данных.');
    }
    res.json({ counts: db.importSnapshot(JSON.parse(readFileSync(example, 'utf8')), { demo: true }) });
  });
  return routes;
}
