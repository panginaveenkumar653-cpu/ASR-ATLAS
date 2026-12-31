import http from 'node:http';
import 'dotenv/config';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createRequire } from 'node:module';
import { Server as SocketServer, type Socket } from 'socket.io';
import { z } from 'zod';
import { loadEnv } from '../config/env';
import { createLogger } from '../lib/logger';
import { createHealthRouter } from '../modules/health/routes';
import { requestId } from '../middleware/request-id';

const requireLegacy = createRequire(import.meta.url);
const legacyApp = requireLegacy('../app.js') as express.Express;
const pool = requireLegacy('../db/pool.js') as import('pg').Pool;
const { verifyAccessToken } = requireLegacy('../auth/tokens.js') as {
  verifyAccessToken(token: string): { userId: string; tokenVersion: number };
};
const { scopeFor } = requireLegacy('../auth/scope-for.js') as {
  scopeFor(
    user: AuthenticatedUser,
    options?: { workAlias?: string; parameterIndex?: number },
  ): { sql: string; values: string[] };
};

interface AuthenticatedUser {
  id: string;
  role: string;
}

interface SocketData {
  user?: AuthenticatedUser;
}

const eventSchema = z.object({
  eventType: z.enum([
    'field_report.created',
    'field_report.review_decided',
    'field_ai.result',
  ]),
  workId: z.string().regex(/^[1-9]\d*$/),
  reportUuid: z.string().uuid().optional(),
  comparisonId: z.string().regex(/^[1-9]\d*$/).optional(),
  status: z.string().max(40).optional(),
  decision: z.string().max(40).optional(),
});

export async function startApi(): Promise<http.Server> {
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
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(requestId);
  app.use(helmet());
  app.use(compression());
  app.use(cors({
    origin: env.CORS_ORIGIN
      ? env.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
      : false,
    credentials: true,
  }));
  app.use(express.json({ limit: '1mb' }));
  app.use(createHealthRouter(pool, env));
  app.use(legacyApp);
  app.use((_request: Request, response: Response) => {
    response.status(404).json({
      code: 'ROUTE_NOT_FOUND',
      message: 'Route not found',
      requestId: response.get('X-Request-Id') || 'unknown',
    });
  });
  app.use((error: unknown, _request: Request, response: Response, next: NextFunction) => {
    void next;
    const status = typeof error === 'object'
      && error !== null
      && 'statusCode' in error
      && typeof error.statusCode === 'number'
      ? error.statusCode
      : 500;
    const safeStatus = status >= 400 && status < 600 ? status : 500;
    const code = typeof error === 'object'
      && error !== null
      && 'code' in error
      && typeof error.code === 'string'
      ? error.code
      : safeStatus === 500 ? 'INTERNAL_ERROR' : `HTTP_${safeStatus}`;
    const message = safeStatus === 500
      ? 'Internal server error'
      : error instanceof Error ? error.message : 'Request failed';
    const requestId = response.get('X-Request-Id') || 'unknown';
    response.status(safeStatus).json({ code, message, requestId });
  });

  const server = http.createServer(app);
  const io = new SocketServer(server, {
    cors: {
      origin: env.CORS_ORIGIN
        ? env.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
        : false,
      credentials: true,
    },
  });
  const socketData = (socket: Socket): SocketData => socket.data as SocketData;
  io.use(async (socket, next) => {
    try {
      const header = socket.handshake.headers.authorization || '';
      const bearer = header.match(/^Bearer\s+(\S+)$/i);
      const token = socket.handshake.auth.token
        || (bearer ? bearer[1] : null);
      if (typeof token !== 'string') {
        next(new Error('Authentication required'));
        return;
      }
      const tokenUser = verifyAccessToken(token);
      const result = await pool.query(
        `SELECT u.id::text AS id, u.is_active,
                u.token_version::text AS token_version,
                r.code AS role
         FROM users u
         JOIN roles r ON r.id = u.role_id
         WHERE u.id = $1`,
        [tokenUser.userId],
      );
      if (
        !result.rowCount
        || !result.rows[0].is_active
        || Number(result.rows[0].token_version) !== tokenUser.tokenVersion
      ) {
        next(new Error('Authentication invalid'));
        return;
      }
      socketData(socket).user = {
        id: result.rows[0].id,
        role: result.rows[0].role,
      };
      next();
    } catch {
      next(new Error('Authentication invalid'));
    }
  });
  io.on('connection', (socket) => {
    const user = socketData(socket).user;
    if (user) {
      void Promise.resolve(socket.join(`user:${user.id}`)).catch((error: unknown) => {
        void error;
        logger.error('Realtime connection setup failed');
      });
    }
  });
  legacyApp.set('io', io);

  let notificationClient: import('pg').PoolClient | null = null;
  try {
    notificationClient = await pool.connect();
    await notificationClient.query('LISTEN asr_field_events');
    notificationClient.on('notification', (notification) => {
      if (!notification.payload) {
        return;
      }
      let rawPayload: unknown;
      try {
        rawPayload = JSON.parse(notification.payload);
      } catch {
        logger.warn('Discarded malformed realtime event');
        return;
      }
      const parsed = eventSchema.safeParse(rawPayload);
      if (!parsed.success) {
        logger.warn('Discarded malformed realtime event');
        return;
      }
      void (async () => {
        const recipients = await pool.query(
          `SELECT u.id::text AS id, r.code AS role
           FROM users u
           JOIN roles r ON r.id = u.role_id
           WHERE u.is_active = true`,
        );
        await Promise.all(recipients.rows.map(async (recipient) => {
          const scope = scopeFor(
            { id: recipient.id, role: recipient.role },
            { workAlias: 'w', parameterIndex: 2 },
          );
          const access = await pool.query(
            `SELECT 1 FROM works w
             WHERE w.id = $1 AND ${scope.sql}
             LIMIT 1`,
            [parsed.data.workId, ...scope.values],
          );
          if (access.rowCount) {
            io.to(`user:${recipient.id}`).emit(
              parsed.data.eventType,
              parsed.data,
            );
          }
        }));
      })().catch((error: unknown) => {
        void error;
        logger.error('Realtime event delivery failed');
      });
    });
  } catch {
    logger.error('Realtime event listener could not start');
  }

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Stopping API process');
    await io.close();
    notificationClient?.release();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  };
  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  server.listen(env.PORT, '127.0.0.1', () => {
    logger.info({ port: env.PORT }, 'ASR Atlas API process listening');
  });
  return server;
}
