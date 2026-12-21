import { Router } from 'express';
import { Registry } from 'housing-agency';
import { registryController } from '../controllers/registry.mjs';
import { fail } from '../middleware/errors.mjs';
import { validateBody } from '../middleware/validation.mjs';
import { workspaceRoutes } from './workspace.mjs';

function methodNotAllowed(allow) {
  return (req, res) => {
    res.set('Allow', allow);
    if (req.method === 'OPTIONS') return res.status(204).end();
    return fail(res, 405, 'METHOD_NOT_ALLOWED', 'Метод недоступен для этого адреса.');
  };
}

function registryRoutes(db, registry, fields) {
  const router = Router();
  const controller = registryController(db, registry);
  const validate = validateBody(fields);
  router.route('/')
    .get(controller.list)
    .post(validate, controller.create)
    .all(methodNotAllowed('GET, HEAD, POST, OPTIONS'));
  router.route('/:id')
    .get(controller.get)
    .put(validate, controller.replace)
    .delete(controller.remove)
    .all(methodNotAllowed('GET, HEAD, PUT, DELETE, OPTIONS'));
  return router;
}

export function apiRoutes(db, shared) {
  const router = Router();
  const readOnly = methodNotAllowed('GET, HEAD, OPTIONS');
  router.use(workspaceRoutes(db, shared));

  router.route('/health').get((req, res) => {
    db.list(Registry.PROPERTIES, {}, { limit: 1 });
    res.json({ status: 'ok' });
  }).all(readOnly);

  router.route('/dictionaries').get((req, res) => {
    const [propertyTypes, clientTypes, operationTypes, operationStatuses] = db.dictionaries();
    res.json({ propertyTypes, clientTypes, operationTypes, operationStatuses });
  }).all(readOnly);

  router.get('/properties/:id/rental', (req, res) => {
    const { from, to, exclude } = req.query;
    res.json({ conflict: db.rentalConflict(req.params.id, from, to, exclude) });
  });
  router.use('/properties', registryRoutes(db, Registry.PROPERTIES, ['address', 'kind', 'apartment', 'area', 'price', 'owner']));
  router.use('/clients', registryRoutes(db, Registry.CLIENTS, ['name', 'kind', 'phone', 'email']));
  router.use('/operations', registryRoutes(db, Registry.OPERATIONS,
    ['home', 'owner', 'client', 'kind', 'date', 'endDate', 'status', 'total']));
  return router;
}
