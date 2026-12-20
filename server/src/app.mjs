import express from 'express';
import { apiRoutes } from './routes/api.mjs';
import { errorHandler, fail } from './middleware/errors.mjs';
import { localOnly } from './middleware/validation.mjs';

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.set('query parser', 'simple');
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.use(localOnly);
  app.use('/api', express.json({ limit: '32kb', inflate: false }), apiRoutes(db));
  app.use((req, res) => fail(res, 404, 'ROUTE_NOT_FOUND', 'Маршрут не найден.'));
  app.use(errorHandler);
  return app;
}
