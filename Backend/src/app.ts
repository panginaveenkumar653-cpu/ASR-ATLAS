import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { createRequire } from 'node:module';
import pinoHttp from 'pino-http';
import type { Env } from './config/env';
import { createLogger } from './lib/logger';

// The existing route modules are JavaScript CommonJS modules. This typed
// entrypoint keeps them runnable while new modules are implemented in TypeScript.
const requireLegacy = createRequire(import.meta.url);
const legacyApp = requireLegacy('./app.js') as Express;

export function createTypedApp(env: Env): Express {
  const logger = createLogger(env);
  const app = express();
  app.set('trust proxy', 1);
  app.use(pinoHttp({
    logger,
    redact: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.body.password',
      'req.body.refreshToken',
      'req.body.accessToken',
      'req.body.phone',
    ],
  }));
  app.use(legacyApp);
  app.use((_request: Request, _response: Response, next: NextFunction) => {
    next();
  });
  return app;
}
