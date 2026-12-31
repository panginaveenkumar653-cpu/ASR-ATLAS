const { timingSafeEqual } = require('node:crypto');
const pool = require('../db/pool');
const { getConfig } = require('../config');
const { HttpError } = require('../errors');
const { verifyAccessToken } = require('../auth/tokens');

async function authenticate(request, _response, next) {
  const authorization = request.get('authorization') || '';
  const match = authorization.match(/^Bearer\s+(\S+)$/i);
  if (!match) {
    next(new HttpError(401, 'A bearer access token is required'));
    return;
  }

  let token;
  try {
    token = verifyAccessToken(match[1]);
  } catch (_error) {
    next(new HttpError(401, 'Access token is invalid or expired'));
    return;
  }

  try {
    const result = await pool.query(
      `SELECT u.id::text AS id, u.email, u.full_name, u.is_active,
              u.token_version::text AS token_version, r.code AS role
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = $1`,
      [token.userId],
    );
    if (
      !result.rowCount
      || !result.rows[0].is_active
      || Number(result.rows[0].token_version) !== token.tokenVersion
    ) {
      next(new HttpError(401, 'User is inactive or no longer exists'));
      return;
    }

    const { id, email, full_name: fullName, role } = result.rows[0];
    request.user = { id, email, fullName, role };
    next();
  } catch (error) {
    next(error);
  }
}

function requireRole(...allowedRoles) {
  return async (request, _response, next) => {
    const canonicalAllowed = allowedRoles.flatMap((role) => (
      role === 'FIELD_OFFICER' ? ['FIELD_OFFICER', 'EA']
        : role === 'APPROVER' ? ['APPROVER', 'AE_AEE', 'DEE', 'EE']
          : [role]
    ));
    if (!request.user || !canonicalAllowed.includes(request.user.role)) {
      try {
        if (request.user) {
          await pool.query(
            `INSERT INTO audit_log
               (actor_user_id, entity_type, entity_id, action)
             VALUES ($1, 'route', $2, 'ROLE_ACCESS_DENIED')`,
            [request.user.id, request.path],
          );
        }
        next(new HttpError(403, 'Your role cannot access this endpoint'));
      } catch (error) {
        next(error);
      }
      return;
    }
    next();
  };
}

function requireBrowserCsrf(request, _response, next) {
  const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
  const origin = request.get('origin');
  const isBrowserRequest = request.get('x-client-type') === 'web'
    || Boolean(origin && getConfig().corsOrigins.includes(origin));
  if (!isWrite || !isBrowserRequest) {
    next();
    return;
  }

  const cookie = (request.get('cookie') || '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('__Host-asr_csrf='));
  let cookieToken = null;
  try {
    cookieToken = cookie
      ? decodeURIComponent(cookie.slice('__Host-asr_csrf='.length))
      : null;
  } catch {
    cookieToken = null;
  }
  const headerToken = request.get('x-csrf-token') || '';
  const cookieBuffer = Buffer.from(cookieToken || '');
  const headerBuffer = Buffer.from(headerToken);
  if (
    cookieBuffer.length === 0
    || cookieBuffer.length !== headerBuffer.length
    || !timingSafeEqual(cookieBuffer, headerBuffer)
  ) {
    next(new HttpError(403, 'A valid CSRF token is required'));
    return;
  }
  next();
}

module.exports = { authenticate, requireBrowserCsrf, requireRole };
