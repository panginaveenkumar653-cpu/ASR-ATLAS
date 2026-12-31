const { randomBytes, randomUUID, timingSafeEqual } = require('node:crypto');
const express = require('express');
const { z } = require('zod');
const pool = require('../db/pool');
const { getConfig } = require('../config');
const { HttpError } = require('../errors');
const {
  authenticate,
  requireBrowserCsrf,
} = require('../middleware/authenticate');
const { hashPassword, validatePassword, verifyPassword } = require('../auth/passwords');
const {
  lockAndCountFailures,
  loginHashes,
  recordLoginFailure,
} = require('../auth/login-attempts');
const {
  REFRESH_GRACE_SECONDS,
  REFRESH_LIFETIME_SECONDS,
  decryptReplacement,
  encryptReplacement,
  hashSecret,
  insertRefreshFamily,
  newCsrfToken,
  newRefreshToken,
} = require('../auth/refresh-tokens');
const { createAccessToken, TOKEN_LIFETIME_SECONDS } = require('../auth/tokens');

const router = express.Router();
const REFRESH_COOKIE = '__Host-asr_refresh';
const CSRF_COOKIE = '__Host-asr_csrf';
let dummyPasswordHash;
const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1),
  client: z.enum(['web', 'field']).optional(),
}).strict();
const refreshRequestSchema = z.object({
  client: z.enum(['web', 'field', 'android']).optional(),
  refreshToken: z.string().optional(),
}).strict();
const passwordRequestSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string(),
}).strict();

function clientType(request) {
  const requestedType = request.body && request.body.client
    ? request.body.client
    : request.get('x-client-type');
  const type = requestedType === 'android' ? 'field' : requestedType;
  if (!['web', 'field'].includes(type)) {
    throw new HttpError(400, 'client must be web or field');
  }
  if (type === 'web') {
    const { corsOrigins } = getConfig();
    if (!request.get('origin') || !corsOrigins.includes(request.get('origin'))) {
      throw new HttpError(403, 'Browser origin is not allowed');
    }
  }
  return type;
}

function readCookie(request, name) {
  const cookieHeader = request.get('cookie') || '';
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== name) {
      continue;
    }
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch (_error) {
      return null;
    }
  }
  return null;
}

function cookieHeader(name, value, options = {}) {
  const attributes = [
    `${name}=${value ? encodeURIComponent(value) : ''}`,
    'Path=/',
    'Secure',
    'SameSite=None',
  ];
  if (name === REFRESH_COOKIE) {
    attributes.push('HttpOnly');
  }
  if (options.clear) {
    attributes.push('Max-Age=0');
  } else {
    attributes.push(`Max-Age=${REFRESH_LIFETIME_SECONDS}`);
  }
  return attributes.join('; ');
}

function setBrowserCookies(response, refreshToken, csrfToken) {
  response.append('Set-Cookie', cookieHeader(REFRESH_COOKIE, refreshToken));
  response.append('Set-Cookie', cookieHeader(CSRF_COOKIE, csrfToken));
}

function clearBrowserCookies(response) {
  response.append('Set-Cookie', cookieHeader(REFRESH_COOKIE, '', { clear: true }));
  response.append('Set-Cookie', cookieHeader(CSRF_COOKIE, '', { clear: true }));
}

function equalSecret(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') {
    return false;
  }
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function browserCsrf(request) {
  const csrfCookie = readCookie(request, CSRF_COOKIE);
  const csrfHeader = request.get('x-csrf-token');
  if (!equalSecret(csrfCookie, csrfHeader)) {
    throw new HttpError(403, 'A valid CSRF token is required');
  }
  return csrfHeader;
}

function validOpaqueToken(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{40,80}$/.test(value);
}

function setNoStore(response) {
  response.set('Cache-Control', 'no-store');
  response.set('Pragma', 'no-cache');
}

function sessionResponse(response, credentials, user, type, statusCode = 200) {
  setNoStore(response);
  if (type === 'web') {
    setBrowserCookies(response, credentials.refreshToken, credentials.csrfToken);
  }
  response.status(statusCode).json({
    data: {
      accessToken: credentials.accessToken,
      tokenType: 'Bearer',
      expiresIn: credentials.expiresIn,
      ...(type !== 'web' ? { refreshToken: credentials.refreshToken } : {}),
      ...(credentials.csrfToken ? { csrfToken: credentials.csrfToken } : {}),
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
      },
    },
  });
}

async function getDummyPasswordHash() {
  if (!dummyPasswordHash) {
    dummyPasswordHash = hashPassword(randomBytes(32).toString('base64url'));
  }
  return dummyPasswordHash;
}

router.post('/login', async (request, response, next) => {
  const parsed = loginSchema.safeParse(request.body);
  if (!parsed.success) {
    next(new HttpError(400, 'email and password are required'));
    return;
  }
  const { email, password } = parsed.data;
  let type;
  try {
    type = clientType(request);
  } catch (error) {
    next(error);
    return;
  }

  const hashes = loginHashes(email, request.ip);
  const client = await pool.connect();
  let inTransaction = false;
  try {
    await client.query('BEGIN');
    inTransaction = true;
    const failures = await lockAndCountFailures(client, hashes);
    const config = getConfig();
    if (
      Number(failures.ip_failures) >= config.loginIpLimit
      || Number(failures.account_failures) >= config.loginAccountLimit
    ) {
      await client.query('ROLLBACK');
      inTransaction = false;
      response.set('Retry-After', String(config.loginWindowSeconds));
      next(new HttpError(429, 'Too many login attempts. Try again later.'));
      return;
    }

    const result = await client.query(
      `SELECT u.id::text AS id, u.email, u.full_name, u.password_hash,
              u.is_active, u.token_version::text AS token_version,
              r.code AS role
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE lower(u.email) = lower($1)
       FOR UPDATE OF u`,
      [email.trim()],
    );
    const user = result.rows[0];
    const passwordMatches = await verifyPassword(
      password,
      user ? user.password_hash : await getDummyPasswordHash(),
    );

    if (!user || !user.is_active || !passwordMatches) {
      await recordLoginFailure(client, hashes);
      await client.query('COMMIT');
      inTransaction = false;
      next(new HttpError(401, 'Email or password is incorrect'));
      return;
    }

    const credentials = await insertRefreshFamily(
      client,
      user.id,
      user.token_version,
      type,
    );
    await client.query('COMMIT');
    inTransaction = false;
    sessionResponse(response, credentials, user, type);
  } catch (error) {
    if (inTransaction) {
      await client.query('ROLLBACK');
    }
    next(error);
  } finally {
    client.release();
  }
});

router.post('/refresh', async (request, response, next) => {
  const parsedBody = refreshRequestSchema.safeParse(request.body || {});
  if (!parsedBody.success) {
    next(new HttpError(400, 'Refresh request is invalid'));
    return;
  }
  let type;
  let rawToken;
  let csrfToken = null;
  try {
    type = clientType(request);
    if (type === 'web') {
      csrfToken = browserCsrf(request);
      rawToken = readCookie(request, REFRESH_COOKIE);
    } else {
      rawToken = request.body && request.body.refreshToken;
    }
    if (!validOpaqueToken(rawToken)) {
      throw new HttpError(401, 'Refresh token is invalid or expired');
    }
  } catch (error) {
    next(error);
    return;
  }

  const client = await pool.connect();
  let inTransaction = false;
  try {
    await client.query('BEGIN');
    inTransaction = true;
    const result = await client.query(
      `SELECT rt.id::text AS token_id, rt.csrf_hash, rt.expires_at, rt.used_at,
              rt.replacement_ciphertext, rt.grace_expires_at,
              f.id::text AS family_id, f.client_type, f.revoked_at,
              u.id::text AS user_id, u.email, u.full_name, u.is_active,
              u.token_version::text AS token_version, r.code AS role
       FROM refresh_tokens rt
       JOIN refresh_token_families f ON f.id = rt.family_id
       JOIN users u ON u.id = f.user_id
       JOIN roles r ON r.id = u.role_id
       WHERE rt.token_hash = $1
       FOR UPDATE OF rt, f`,
      [hashSecret(rawToken)],
    );
    const session = result.rows[0];
    if (!session || session.client_type !== type || session.revoked_at) {
      throw new HttpError(401, 'Refresh token is invalid or expired');
    }
    if (
      type === 'web'
      && (!session.csrf_hash || !equalSecret(hashSecret(csrfToken), session.csrf_hash))
    ) {
      throw new HttpError(403, 'A valid CSRF token is required');
    }

    if (session.used_at) {
      if (
        session.is_active
        && new Date(session.expires_at).getTime() > Date.now()
        && session.grace_expires_at
        && new Date(session.grace_expires_at).getTime() > Date.now()
        && session.replacement_ciphertext
      ) {
        const replacement = decryptReplacement(session.replacement_ciphertext);
        const credentials = {
          ...replacement,
          accessToken: createAccessToken(
            session.user_id,
            Number(session.token_version),
          ),
          expiresIn: TOKEN_LIFETIME_SECONDS,
        };
        await client.query('COMMIT');
        inTransaction = false;
        sessionResponse(response, credentials, {
          id: session.user_id,
          email: session.email,
          full_name: session.full_name,
          role: session.role,
        }, type);
        return;
      }
      await client.query(
        `UPDATE refresh_token_families
         SET revoked_at = COALESCE(revoked_at, now()),
             revocation_reason = COALESCE(revocation_reason, 'refresh token reuse')
         WHERE id = $1`,
        [session.family_id],
      );
      await client.query('COMMIT');
      inTransaction = false;
      if (type === 'web') {
        clearBrowserCookies(response);
      }
      next(new HttpError(401, 'Refresh token reuse detected; sign in again'));
      return;
    }

    if (
      new Date(session.expires_at).getTime() <= Date.now()
      || !session.is_active
    ) {
      await client.query(
        `UPDATE refresh_token_families
         SET revoked_at = COALESCE(revoked_at, now()),
             revocation_reason = COALESCE(revocation_reason, $2)
         WHERE id = $1`,
        [session.family_id, session.is_active ? 'expired' : 'user inactive'],
      );
      await client.query('COMMIT');
      inTransaction = false;
      if (type === 'web') {
        clearBrowserCookies(response);
      }
      next(new HttpError(401, 'Refresh token is invalid or expired'));
      return;
    }

    const nextRefreshToken = newRefreshToken();
    const nextCsrfToken = type === 'web' ? newCsrfToken() : null;
    const replacementCiphertext = encryptReplacement({
      refreshToken: nextRefreshToken,
      csrfToken: nextCsrfToken,
    });
    await client.query(
      `UPDATE refresh_tokens
       SET used_at = now(),
           replacement_ciphertext = $2,
           grace_expires_at = now() + ($3 * interval '1 second')
       WHERE id = $1`,
      [session.token_id, replacementCiphertext, REFRESH_GRACE_SECONDS],
    );
    await client.query(
      `INSERT INTO refresh_tokens (id, family_id, token_hash, csrf_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        randomUUID(),
        session.family_id,
        hashSecret(nextRefreshToken),
        nextCsrfToken ? hashSecret(nextCsrfToken) : null,
        new Date(Date.now() + REFRESH_LIFETIME_SECONDS * 1000),
      ],
    );
    const credentials = {
      accessToken: createAccessToken(session.user_id, Number(session.token_version)),
      expiresIn: TOKEN_LIFETIME_SECONDS,
      refreshToken: nextRefreshToken,
      csrfToken: nextCsrfToken,
    };
    await client.query('COMMIT');
    inTransaction = false;
    sessionResponse(response, credentials, {
      id: session.user_id,
      email: session.email,
      full_name: session.full_name,
      role: session.role,
    }, type);
  } catch (error) {
    if (inTransaction) {
      await client.query('ROLLBACK');
    }
    next(error);
  } finally {
    client.release();
  }
});

router.post('/logout', async (request, response, next) => {
  const parsedBody = refreshRequestSchema.safeParse(request.body || {});
  if (!parsedBody.success) {
    next(new HttpError(400, 'Logout request is invalid'));
    return;
  }
  let type;
  let rawToken;
  let csrfToken = null;
  try {
    type = clientType(request);
    if (type === 'web') {
      rawToken = readCookie(request, REFRESH_COOKIE);
      if (rawToken) {
        csrfToken = browserCsrf(request);
      }
    } else {
      rawToken = request.body && request.body.refreshToken;
    }
  } catch (error) {
    next(error);
    return;
  }

  if (!validOpaqueToken(rawToken)) {
    if (type === 'web') {
      clearBrowserCookies(response);
    }
    response.status(204).end();
    return;
  }

  const client = await pool.connect();
  let inTransaction = false;
  try {
    await client.query('BEGIN');
    inTransaction = true;
    const result = await client.query(
      `SELECT rt.csrf_hash, f.id::text AS family_id, f.client_type
       FROM refresh_tokens rt
       JOIN refresh_token_families f ON f.id = rt.family_id
       WHERE rt.token_hash = $1
       FOR UPDATE OF rt, f`,
      [hashSecret(rawToken)],
    );
    const session = result.rows[0];
    if (session && session.client_type !== type) {
      throw new HttpError(401, 'Refresh token is invalid');
    }
    if (
      session
      && type === 'web'
      && (!session.csrf_hash || !equalSecret(hashSecret(csrfToken), session.csrf_hash))
    ) {
      throw new HttpError(403, 'A valid CSRF token is required');
    }
    if (session) {
      await client.query(
        `UPDATE refresh_token_families
         SET revoked_at = COALESCE(revoked_at, now()),
             revocation_reason = COALESCE(revocation_reason, 'logout')
         WHERE id = $1`,
        [session.family_id],
      );
    }
    await client.query('COMMIT');
    inTransaction = false;
    if (type === 'web') {
      clearBrowserCookies(response);
    }
    response.status(204).end();
  } catch (error) {
    if (inTransaction) {
      await client.query('ROLLBACK');
    }
    next(error);
  } finally {
    client.release();
  }
});

router.post('/password', authenticate, requireBrowserCsrf, async (request, response, next) => {
  const parsed = passwordRequestSchema.safeParse(request.body);
  if (!parsed.success) {
    next(new HttpError(400, 'currentPassword and newPassword are required'));
    return;
  }
  const { currentPassword, newPassword } = parsed.data;
  try {
    validatePassword(newPassword);
  } catch (error) {
    next(new HttpError(400, error.message));
    return;
  }

  const client = await pool.connect();
  let inTransaction = false;
  try {
    await client.query('BEGIN');
    inTransaction = true;
    const result = await client.query(
      `SELECT password_hash
       FROM users
       WHERE id = $1 AND is_active = true
       FOR UPDATE`,
      [request.user.id],
    );
    if (
      !result.rowCount
      || !(await verifyPassword(currentPassword, result.rows[0].password_hash))
    ) {
      throw new HttpError(401, 'Current password is incorrect');
    }
    const passwordHash = await hashPassword(newPassword);
    await client.query(
      `UPDATE users
       SET password_hash = $2, token_version = token_version + 1
       WHERE id = $1`,
      [request.user.id, passwordHash],
    );
    await client.query(
      `UPDATE refresh_token_families
       SET revoked_at = COALESCE(revoked_at, now()),
           revocation_reason = COALESCE(revocation_reason, 'password changed')
       WHERE user_id = $1`,
      [request.user.id],
    );
    await client.query(
      `INSERT INTO audit_log (actor_user_id, entity_type, entity_id, action)
       VALUES ($1, 'user', $1, 'PASSWORD_CHANGED')`,
      [request.user.id],
    );
    await client.query('COMMIT');
    inTransaction = false;
    setNoStore(response);
    response.status(204).end();
  } catch (error) {
    if (inTransaction) {
      await client.query('ROLLBACK');
    }
    next(error);
  } finally {
    client.release();
  }
});

module.exports = router;
