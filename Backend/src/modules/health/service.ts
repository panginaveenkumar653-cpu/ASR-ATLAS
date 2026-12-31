import type { Pool } from 'pg';
import type { Env } from '../../config/env';
import type { HealthResponse } from './schema';
import { checkDatabase } from './queries';

export async function getHealth(pool: Pool, env: Env): Promise<HealthResponse> {
  const database = await checkDatabase(pool)
    ? 'connected'
    : 'unavailable';
  const storage = env.S3_ENDPOINT
    && env.S3_BUCKET
    && env.S3_ACCESS_KEY_ID
    && env.S3_SECRET_ACCESS_KEY
    ? 'configured'
    : 'unconfigured';
  return {
    process: database === 'connected' ? 'ok' : 'degraded',
    database,
    storage,
    queue: process.env.WORKER_PROCESS === 'true' ? 'ok' : 'unknown',
  };
}
