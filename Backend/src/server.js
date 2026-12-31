require('dotenv').config();

const http = require('node:http');
const { Server } = require('socket.io');
const { getConfig } = require('./config');
const config = getConfig();
const app = require('./app');
const pool = require('./db/pool');
const { verifyAccessToken } = require('./auth/tokens');

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: config.corsOrigins,
    credentials: true,
  },
});

io.use(async (socket, next) => {
  try {
    const header = socket.handshake.headers.authorization || '';
    const bearer = header.match(/^Bearer\s+(\S+)$/i);
    const token = socket.handshake.auth?.token || (bearer ? bearer[1] : null);
    if (typeof token !== 'string') {
      next(new Error('Authentication required'));
      return;
    }
    const payload = verifyAccessToken(token);
    const user = await pool.query(
      `SELECT u.id::text AS id, u.is_active,
              u.token_version::text AS token_version,
              r.code AS role
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = $1`,
      [payload.userId],
    );
    if (
      !user.rowCount
      || !user.rows[0].is_active
      || Number(user.rows[0].token_version) !== payload.tokenVersion
    ) {
      next(new Error('Authentication invalid'));
      return;
    }
    socket.data.user = {
      id: user.rows[0].id,
      role: user.rows[0].role,
    };
    next();
  } catch (_error) {
    next(new Error('Authentication invalid'));
  }
});

io.on('connection', async (socket) => {
  const user = socket.data.user;
  await socket.join(`user:${user.id}`);
  if (user.role === 'ADMIN') {
    await socket.join('area:admin');
  } else if (user.role === 'FIELD_OFFICER') {
    const assignments = await pool.query(
      `WITH ranked AS (
         SELECT gp_id::text AS gp_id, action,
                row_number() OVER (
                  PARTITION BY user_id,
                    CASE WHEN gp_id IS NOT NULL THEN 'gp:' || gp_id::text END
                  ORDER BY id DESC
                ) AS position
         FROM user_assignments
         WHERE user_id = $1 AND gp_id IS NOT NULL
       )
       SELECT gp_id FROM ranked
       WHERE position = 1 AND action = 'GRANT'`,
      [user.id],
    );
    for (const assignment of assignments.rows) {
      await socket.join(`area:gp:${assignment.gp_id}`);
    }
  } else if (user.role === 'APPROVER') {
    const assignments = await pool.query(
      `WITH ranked AS (
         SELECT mandal_id::text AS mandal_id, action,
                row_number() OVER (
                  PARTITION BY user_id,
                    CASE WHEN mandal_id IS NOT NULL
                      THEN 'mandal:' || mandal_id::text END
                  ORDER BY id DESC
                ) AS position
         FROM user_assignments
         WHERE user_id = $1 AND mandal_id IS NOT NULL
       )
       SELECT mandal_id FROM ranked
       WHERE position = 1 AND action = 'GRANT'`,
      [user.id],
    );
    for (const assignment of assignments.rows) {
      await socket.join(`area:mandal:${assignment.mandal_id}`);
    }
  }
});

app.set('io', io);

async function listenForFieldEvents() {
  const listener = await pool.connect();
  await listener.query('LISTEN asr_field_events');
  listener.on('notification', async (notification) => {
    try {
      if (!notification.payload) {
        return;
      }
      const payload = JSON.parse(notification.payload);
      io.to('area:admin').emit(payload.eventType, payload);
      io.to(`work:${payload.workId}`).emit(payload.eventType, payload);

      const areas = await pool.query(
        `WITH ranked_links AS (
           SELECT habitation_id, action,
                  row_number() OVER (
                    PARTITION BY work_id, habitation_id ORDER BY id DESC
                  ) AS position
           FROM work_habitations
           WHERE work_id = $1
         )
         SELECT DISTINCT gp.id::text AS gp_id,
                gp.mandal_id::text AS mandal_id
         FROM ranked_links links
         JOIN habitations h ON h.id = links.habitation_id
         JOIN gram_panchayats gp ON gp.id = h.gram_panchayat_id
         WHERE links.position = 1 AND links.action = 'LINK'`,
        [payload.workId],
      );
      for (const area of areas.rows) {
        io.to(`area:gp:${area.gp_id}`).emit(payload.eventType, payload);
        io.to(`area:mandal:${area.mandal_id}`).emit(payload.eventType, payload);
      }
    } catch (error) {
      console.error('Unable to deliver field realtime event', error);
    }
  });
  listener.on('error', (error) => {
    console.error('Realtime PostgreSQL listener failed', error);
  });
}

server.listen(config.port, '127.0.0.1', async () => {
  try {
    await listenForFieldEvents();
  } catch (error) {
    console.error('Unable to start realtime event listener', error);
  }
  console.log(`ASR Atlas API listening on 127.0.0.1:${config.port}`);
});

async function shutDown(signal) {
  console.log(`${signal} received; closing API server`);
  io.close();
  server.close(async (serverError) => {
    try {
      await pool.end();
    } catch (poolError) {
      console.error('Failed to close the database pool', poolError);
      process.exitCode = 1;
    }
    if (serverError) {
      console.error('Failed to close the API server', serverError);
      process.exitCode = 1;
    }
  });
}

process.on('SIGINT', () => shutDown('SIGINT'));
process.on('SIGTERM', () => shutDown('SIGTERM'));
