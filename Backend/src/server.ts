import http from 'node:http';
import 'dotenv/config';
import { Server as SocketServer } from 'socket.io';
import { loadEnv } from './config/env';
import { createLogger } from './lib/logger';
import { createTypedApp } from './app';
import { createJobBoss } from './db/jobs';

const env = loadEnv();
const logger = createLogger(env);
const expressApp = createTypedApp(env);
const server = http.createServer(expressApp);
const io = new SocketServer(server, {
  cors: {
    origin: env.CORS_ORIGIN
      ? env.CORS_ORIGIN.split(',').map((origin) => origin.trim())
      : false,
    credentials: true,
  },
});

const boss = createJobBoss(env);

async function start(): Promise<void> {
  await boss.start();
  server.listen(env.PORT, '127.0.0.1', () => {
    logger.info({ port: env.PORT }, 'ASR Atlas API listening');
  });
}

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'Shutting down');
  await io.close();
  await boss.stop({ graceful: true });
  server.close(() => {
    process.exit(0);
  });
}

process.once('SIGINT', () => {
  void shutdown('SIGINT');
});
process.once('SIGTERM', () => {
  void shutdown('SIGTERM');
});

void start();

export { io, server };
