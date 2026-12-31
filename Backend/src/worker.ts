import { startWorker } from './processes/worker';

startWorker().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Worker process failed');
  process.exit(1);
});
