const express = require('express');
const cors = require('cors');
const { randomUUID } = require('node:crypto');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit').rateLimit
  || require('express-rate-limit');
const { getConfig, getStorageConfig } = require('./config');
const {
  authenticate,
  requireBrowserCsrf,
  requireRole,
} = require('./middleware/authenticate');
const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const workRoutes = require('./routes/works');
const issueRoutes = require('./routes/issues');
const fieldRoutes = require('./routes/field');
const dashboardRoutes = require('./routes/dashboard');
const masterContractRoutes = require('./routes/master-contract');
const fieldSyncRoutes = require('./routes/field-sync');
const pool = require('./db/pool');

const app = express();
const config = getConfig();

function assertAuthenticatedRouter(router, name) {
  const layers = router.stack || [];
  const authenticationIndex = layers.findIndex((layer) => layer.handle === authenticate);
  const firstRouteIndex = layers.findIndex((layer) => layer.route);
  if (
    authenticationIndex < 0
    || (firstRouteIndex >= 0 && authenticationIndex > firstRouteIndex)
  ) {
    throw new Error(`${name} is missing its declared authentication access rule`);
  }
}

assertAuthenticatedRouter(workRoutes, 'work routes');
assertAuthenticatedRouter(issueRoutes, 'issue routes');
assertAuthenticatedRouter(fieldRoutes, 'field routes');
assertAuthenticatedRouter(dashboardRoutes, 'dashboard routes');
assertAuthenticatedRouter(masterContractRoutes, 'master contract routes');
assertAuthenticatedRouter(fieldSyncRoutes, 'field sync routes');

app.disable('x-powered-by');
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use((request, response, next) => {
  const startedAt = process.hrtime.bigint();
  response.on('finish', () => {
    const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    console.log(JSON.stringify({
      event: 'http_request',
      method: request.method,
      path: request.path,
      status: response.statusCode,
      elapsedMs: Math.round(elapsedMs),
    }));
  });
  next();
});
app.use(rateLimit({
  windowMs: config.generalRateLimitWindowSeconds * 1000,
  limit: config.generalRateLimitRequests,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: (request) => request.path === '/api/v1/health/live',
  handler: (_request, response) => {
    response.status(429).json({ error: 'Too many requests' });
  },
}));

app.use(cors({
  origin: config.corsOrigins,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'OPTIONS'],
  allowedHeaders: [
    'Authorization',
    'Content-Type',
    'X-Client-Type',
    'X-CSRF-Token',
    'X-File-Name',
    'X-File-Category',
    'X-Captured-At',
  ],
}));
app.use(express.json({ limit: '1mb' }));

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1', authenticate, requireBrowserCsrf);
app.use('/api/v1/works', workRoutes);
app.use('/api/v1/issues', issueRoutes);
app.use('/api/v1/field', fieldRoutes);
app.use('/api/v1', fieldSyncRoutes);
app.use('/api/v1/dashboard', dashboardRoutes);
app.use('/api/v1', masterContractRoutes);

app.get('/api/v1/health/live', (_request, response) => {
  response.set('Cache-Control', 'no-store');
  response.json({ data: { status: 'ok' } });
});

app.get(
  '/api/v1/health',
  authenticate,
  async (_request, response, next) => {
    try {
      const result = await pool.query(
        'SELECT PostGIS_Full_Version() AS postgis',
      );
      let storage = 'unconfigured';
      try {
        getStorageConfig();
        storage = 'configured';
      } catch (_storageError) {
        storage = 'unconfigured';
      }
      let queue = 'unknown';
      try {
        const photoQueue = await pool.query(
          `SELECT count(*) FILTER (WHERE state IN ('pending', 'running'))::text AS active
           FROM field_photo_jobs`,
        );
        const aiQueue = await pool.query(
          `SELECT count(*) FILTER (WHERE state IN ('pending', 'running'))::text AS active
           FROM field_ai_jobs`,
        );
        queue = {
          photoJobs: Number(photoQueue.rows[0].active),
          aiJobs: Number(aiQueue.rows[0].active),
        };
      } catch (_queueError) {
        queue = 'unknown';
      }
      response.json({
        data: {
          status: 'ok',
          process: 'ok',
          database: 'connected',
          postgis: result.rows[0].postgis,
          storage,
          queue,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

app.get('/api/v1/me', authenticate, async (request, response, next) => {
  try {
    const assignments = await pool.query(
      `SELECT id::text AS id,
              mandal_id::text AS "mandalId",
              gp_id::text AS "gpId",
              department_id::text AS "departmentId",
              valid_from AS "validFrom",
              valid_to AS "validTo"
       FROM jurisdictions
       WHERE user_id = $1
         AND is_test = false
         AND valid_from <= CURRENT_TIMESTAMP
         AND (valid_to IS NULL OR valid_to > CURRENT_TIMESTAMP)
       ORDER BY id`,
      [request.user.id],
    );

    response.json({
      data: {
        user: request.user,
        assignments: assignments.rows,
      },
    });
  } catch (error) {
    next(error);
  }
});

app.use('/api/v1/users', authenticate, requireRole('ADMIN'), adminRoutes.users);
app.use('/api/v1/assignments', authenticate, requireRole('ADMIN'), adminRoutes.assignments);

app.use((_request, response) => {
  const requestId = randomUUID();
  response.set('X-Request-Id', requestId);
  response.status(404).json({
    code: 'ROUTE_NOT_FOUND',
    message: 'Route not found',
    requestId,
  });
});

app.use((error, _request, response, _next) => {
  const requestId = response.get('X-Request-Id') || randomUUID();
  response.set('X-Request-Id', requestId);
  const statusCode = Number.isInteger(error.statusCode)
    ? error.statusCode
    : error.status;
  if (Number.isInteger(statusCode) && statusCode >= 400 && statusCode < 600) {
    response.status(statusCode).json({
      code: error.code || `HTTP_${statusCode}`,
      message: error.message,
      requestId,
    });
    return;
  }
  console.error(error);
  response.status(500).json({
    code: 'INTERNAL_ERROR',
    message: 'Internal server error',
    requestId,
  });
});

module.exports = app;
