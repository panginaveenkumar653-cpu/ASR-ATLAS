import 'dotenv/config';
import { loadEnv } from '../config/env';
import { createLogger } from '../lib/logger';
import { createJobBoss } from '../db/jobs';

export async function startWorker(): Promise<void> {
  let env;
  try {
    env = loadEnv();
  } catch (error) {
    throw new Error(
      error instanceof Error ? `Configuration error: ${error.message}` : 'Configuration error',
      { cause: error },
    );
  }
  const logger = createLogger(env);
  const boss = createJobBoss(env);
  await boss.start();
  await boss.work('field.photo.check', async () => {
    logger.info({ queue: 'field.photo.check' }, 'Photo job processor ready');
  });
  await boss.work('field.ai.compare', async () => {
    logger.info({ queue: 'field.ai.compare' }, 'AI job processor ready');
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Stopping worker');
    await boss.stop({ graceful: true });
  };
  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}
