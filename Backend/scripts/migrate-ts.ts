import 'dotenv/config';
import { loadEnv } from '../src/config/env';
import { migrate } from '../src/db/migrate';

const env = loadEnv();
migrate(env)
  .then((files) => {
    console.log(files.length
      ? `Applied ${files.join(', ')}`
      : 'No migrations pending');
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Migration failed');
    process.exitCode = 1;
  });
