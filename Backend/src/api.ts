import { startApi } from './processes/api';

startApi().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'API process failed');
  process.exit(1);
});
