import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import type { Env } from '../../config/env';
import { getHealth } from './service';

export function createHealthRouter(pool: Pool, env: Env): Router {
  const router = Router();
  router.get('/health', async (_request: Request, response: Response) => {
    const health = await getHealth(pool, env);
    response.set('Cache-Control', 'no-store');
    response.status(health.database === 'connected' ? 200 : 503).json({
      data: health,
    });
  });
  return router;
}
