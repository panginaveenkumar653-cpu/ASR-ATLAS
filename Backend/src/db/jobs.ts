import { PgBoss, type Job } from 'pg-boss';
import type { Env } from '../config/env';

export type FieldJobData = {
  photoId: number;
};

export type AiJobData = {
  comparisonId: number;
};

export function createJobBoss(env: Env): PgBoss {
  return new PgBoss({
    connectionString: env.DATABASE_URL,
    ssl: env.PGSSL === 'true' ? true : undefined,
    schema: 'pgboss',
  });
}

export async function publishFieldPhotoJob(
  boss: PgBoss,
  data: FieldJobData,
): Promise<string | null> {
  return boss.send('field.photo.check', data, {
    retryLimit: 5,
    retryDelay: 30,
    expireInSeconds: 3600,
  });
}

export async function publishAiJob(
  boss: PgBoss,
  data: AiJobData,
): Promise<string | null> {
  return boss.send('field.ai.compare', data, {
    retryLimit: 5,
    retryDelay: 60,
    expireInSeconds: 7200,
  });
}

export type PgBossJob = Job<FieldJobData | AiJobData>;
