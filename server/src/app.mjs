import express from 'express';
import { fileURLToPath } from 'node:url';
import { apiRoutes } from './routes/api.mjs';
import { errorHandler, fail } from './middleware/errors.mjs';
import { officeAccess } from './middleware/office.mjs';
import { localOnly } from './middleware/validation.mjs';
import { employeeAccess } from './middleware/auth.mjs';

export function createApp(db, employees, office) {
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.set('query parser', 'simple');
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    res.set('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'");
    next();
  });
  app.locals.shared = Boolean(office);
  app.use(office ? officeAccess(office) : localOnly);
  app.use('/api', express.json({ limit: '32kb', inflate: false }),
    employeeAccess(employees, app.locals.shared), apiRoutes(db, app.locals.shared));
  app.use(express.static(fileURLToPath(new URL('../../client/dist/', import.meta.url))));
  app.use((req, res) => fail(res, 404, 'ROUTE_NOT_FOUND', 'Маршрут не найден.'));
  app.use(errorHandler);
  return app;
}
