const express = require('express');
const pool = require('../db/pool');
const { HttpError } = require('../errors');
const { hashPassword, validatePassword } = require('../auth/passwords');
const { validateAssignmentForRole } = require('../auth/assignment-policy');

const users = express.Router();
const assignments = express.Router();
const validRoles = new Set(['ADMIN', 'FIELD_OFFICER', 'APPROVER']);

function positiveId(value, label) {
  if (
    (typeof value !== 'string' && typeof value !== 'number')
    || !/^[1-9]\d*$/.test(String(value))
    || !Number.isSafeInteger(Number(value))
  ) {
    throw new HttpError(400, `${label} must be a positive integer`);
  }
  return String(value);
}

function normalizeUserInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'A JSON object is required');
  }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  const role = typeof body.role === 'string' ? body.role.trim().toUpperCase() : '';
  const phone = body.phone === undefined || body.phone === null
    ? null
    : typeof body.phone === 'string' ? body.phone.trim() : '';

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new HttpError(400, 'email must be a valid email address');
  }
  if (!fullName || fullName.length > 200) {
    throw new HttpError(400, 'fullName must contain 1 to 200 characters');
  }
  if (!validRoles.has(role)) {
    throw new HttpError(400, 'role must be ADMIN, FIELD_OFFICER, or APPROVER');
  }
  if (phone !== null && (!phone || phone.length > 40)) {
    throw new HttpError(400, 'phone must contain 1 to 40 characters when provided');
  }
  try {
    validatePassword(body.password);
  } catch (error) {
    throw new HttpError(400, error.message);
  }
  return { email, fullName, role, password: body.password, phone };
}

users.get('/', async (_request, response, next) => {
  try {
    const result = await pool.query(
      `SELECT u.id::text AS id, u.email, u.full_name AS "fullName",
              r.code AS role, u.is_active AS "isActive", u.created_at AS "createdAt"
       FROM users u
       JOIN roles r ON r.id = u.role_id
       ORDER BY u.id`,
    );
    response.json({ data: result.rows });
  } catch (error) {
    next(error);
  }
});

users.post('/', async (request, response, next) => {
  try {
    const input = normalizeUserInput(request.body);
    const passwordHash = await hashPassword(input.password);
    const result = await pool.query(
      `WITH created AS (
         INSERT INTO users (email, full_name, password_hash, role_id, phone)
         SELECT $1, $2, $3, r.id, $5
         FROM roles r
         WHERE r.code = $4
         RETURNING id, email, full_name
       ), logged AS (
         INSERT INTO audit_log (actor_user_id, entity_type, entity_id, action, new_values)
         SELECT $6, 'user', created.id::text, 'USER_CREATED',
                jsonb_build_object(
                  'email', created.email,
                  'fullName', created.full_name,
                  'role', $4
                )
         FROM created
         RETURNING id
       )
       SELECT id::text AS id, email, full_name AS "fullName"
       FROM created`,
      [input.email, input.fullName, passwordHash, input.role, input.phone, request.user.id],
    );
    if (!result.rowCount) {
      throw new Error(`Configured role ${input.role} was not found`);
    }
    response.status(201).json({
      data: {
        ...result.rows[0],
        role: input.role,
      },
    });
  } catch (error) {
    if (error.code === '23505') {
      next(new HttpError(409, 'A user with that email already exists'));
      return;
    }
    next(error);
  }
});

users.patch('/:id', async (request, response, next) => {
  let userId;
  try {
    userId = positiveId(request.params.id, 'id');
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new HttpError(400, 'A JSON object is required');
    }
    if (body.isActive === undefined && body.phone === undefined) {
      throw new HttpError(400, 'Provide isActive or phone');
    }
    if (body.isActive !== undefined && typeof body.isActive !== 'boolean') {
      throw new HttpError(400, 'isActive must be a boolean');
    }
    if (
      body.phone !== undefined
      && body.phone !== null
      && (typeof body.phone !== 'string' || !body.phone.trim() || body.phone.trim().length > 40)
    ) {
      throw new HttpError(400, 'phone must be null or contain 1 to 40 characters');
    }
  } catch (error) {
    next(error);
    return;
  }

  const body = request.body;
  const client = await pool.connect();
  let inTransaction = false;
  try {
    await client.query('BEGIN');
    inTransaction = true;
    const beforeResult = await client.query(
      `SELECT id::text AS id, phone, is_active
       FROM users
       WHERE id = $1
       FOR UPDATE`,
      [userId],
    );
    if (!beforeResult.rowCount) {
      throw new HttpError(404, 'User not found');
    }
    const before = beforeResult.rows[0];
    const phoneProvided = body.phone !== undefined;
    const activeProvided = body.isActive !== undefined;
    const nextPhone = phoneProvided ? body.phone : before.phone;
    const nextActive = activeProvided ? body.isActive : before.is_active;
    const updated = await client.query(
      `UPDATE users
       SET phone = $2,
           is_active = $3,
           token_version = token_version + CASE
             WHEN is_active IS DISTINCT FROM $3 THEN 1 ELSE 0 END
       WHERE id = $1
       RETURNING id::text AS id, email, full_name AS "fullName",
                 is_active AS "isActive"`,
      [userId, nextPhone, nextActive],
    );
    if (before.is_active && !nextActive) {
      await client.query(
        `UPDATE refresh_token_families
         SET revoked_at = COALESCE(revoked_at, now()),
             revocation_reason = COALESCE(revocation_reason, 'user deactivated')
         WHERE user_id = $1`,
        [userId],
      );
    }
    await client.query(
      `INSERT INTO audit_log
         (actor_user_id, entity_type, entity_id, action, old_values, new_values)
       VALUES ($1, 'user', $2, 'USER_UPDATED', $3::jsonb, $4::jsonb)`,
      [
        request.user.id,
        userId,
        JSON.stringify({ phone: before.phone, isActive: before.is_active }),
        JSON.stringify({ phone: nextPhone, isActive: nextActive }),
      ],
    );
    await client.query('COMMIT');
    inTransaction = false;
    response.json({ data: updated.rows[0] });
  } catch (error) {
    if (inTransaction) {
      await client.query('ROLLBACK');
    }
    next(error);
  } finally {
    client.release();
  }
});

assignments.get('/', async (request, response, next) => {
  let userId;
  try {
    userId = request.query.userId === undefined
      ? null
      : positiveId(request.query.userId, 'userId');
  } catch (error) {
    next(error);
    return;
  }

  try {
    const result = await pool.query(
      `SELECT ua.id::text AS id, ua.user_id::text AS "userId",
              ua.mandal_id::text AS "mandalId", ua.gp_id::text AS "gpId",
              ua.action, ua.created_by::text AS "createdBy", ua.created_at AS "createdAt"
       FROM user_assignments ua
       WHERE ($1::bigint IS NULL OR ua.user_id = $1)
       ORDER BY ua.id`,
      [userId],
    );
    response.json({ data: result.rows });
  } catch (error) {
    next(error);
  }
});

assignments.post('/', async (request, response, next) => {
  const body = request.body || {};
  let userId;
  let mandalId = null;
  let gpId = null;
  try {
    userId = positiveId(body.userId, 'userId');
    mandalId = body.mandalId === undefined ? null : positiveId(body.mandalId, 'mandalId');
    gpId = body.gpId === undefined ? null : positiveId(body.gpId, 'gpId');
  } catch (error) {
    next(error);
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const userResult = await client.query(
      `SELECT u.id, r.code AS role
       FROM users u JOIN roles r ON r.id = u.role_id
       WHERE u.id = $1 AND u.is_active = true
       FOR UPDATE OF u`,
      [userId],
    );
    if (!userResult.rowCount) {
      throw new HttpError(404, 'Active user not found');
    }
    validateAssignmentForRole(userResult.rows[0].role, mandalId, gpId);

    const areaTable = gpId ? 'gram_panchayats' : 'mandals';
    const areaId = gpId || mandalId;
    const areaResult = await client.query(
      `SELECT id FROM ${areaTable} WHERE id = $1 FOR KEY SHARE`,
      [areaId],
    );
    if (!areaResult.rowCount) {
      throw new HttpError(404, 'Assignment area not found');
    }

    const latest = await client.query(
      `SELECT action FROM user_assignments
       WHERE user_id = $1
         AND mandal_id IS NOT DISTINCT FROM $2::bigint
         AND gp_id IS NOT DISTINCT FROM $3::bigint
       ORDER BY id DESC LIMIT 1`,
      [userId, mandalId, gpId],
    );
    if (latest.rows[0] && latest.rows[0].action === 'GRANT') {
      throw new HttpError(409, 'This area is already assigned to the user');
    }

    const inserted = await client.query(
      `INSERT INTO user_assignments
         (user_id, mandal_id, gp_id, action, created_by)
       VALUES ($1, $2, $3, 'GRANT', $4)
       RETURNING id::text AS id, user_id::text AS "userId",
                 mandal_id::text AS "mandalId", gp_id::text AS "gpId",
                 action, created_at AS "createdAt"`,
      [userId, mandalId, gpId, request.user.id],
    );
    await client.query(
      `INSERT INTO audit_log
         (actor_user_id, entity_type, entity_id, action, new_values)
       VALUES ($1, 'user_assignment', $2, 'AREA_GRANTED', $3::jsonb)`,
      [
        request.user.id,
        inserted.rows[0].id,
        JSON.stringify({ userId, mandalId, gpId, action: 'GRANT' }),
      ],
    );
    await client.query('COMMIT');
    response.status(201).json({ data: inserted.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
});

assignments.post('/:id/revoke', async (request, response, next) => {
  let grantId;
  try {
    grantId = positiveId(request.params.id, 'id');
  } catch (error) {
    next(error);
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const grant = await client.query(
      `SELECT id, user_id, mandal_id, gp_id
       FROM user_assignments
       WHERE id = $1 AND action = 'GRANT'
       FOR UPDATE`,
      [grantId],
    );
    if (!grant.rowCount) {
      throw new HttpError(404, 'Grant assignment not found');
    }

    const row = grant.rows[0];
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [row.user_id]);
    const latest = await client.query(
      `SELECT id, action FROM user_assignments
       WHERE user_id = $1
         AND mandal_id IS NOT DISTINCT FROM $2::bigint
         AND gp_id IS NOT DISTINCT FROM $3::bigint
       ORDER BY id DESC LIMIT 1`,
      [row.user_id, row.mandal_id, row.gp_id],
    );
    if (String(latest.rows[0].id) !== String(row.id) || latest.rows[0].action !== 'GRANT') {
      throw new HttpError(409, 'This assignment is no longer active');
    }

    const revoked = await client.query(
      `INSERT INTO user_assignments
         (user_id, mandal_id, gp_id, action, created_by)
       VALUES ($1, $2, $3, 'REVOKE', $4)
       RETURNING id::text AS id, user_id::text AS "userId",
                 mandal_id::text AS "mandalId", gp_id::text AS "gpId",
                 action, created_at AS "createdAt"`,
      [row.user_id, row.mandal_id, row.gp_id, request.user.id],
    );
    await client.query(
      `INSERT INTO audit_log
         (actor_user_id, entity_type, entity_id, action, new_values)
       VALUES ($1, 'user_assignment', $2, 'AREA_REVOKED', $3::jsonb)`,
      [
        request.user.id,
        revoked.rows[0].id,
        JSON.stringify({
          userId: String(row.user_id),
          mandalId: row.mandal_id === null ? null : String(row.mandal_id),
          gpId: row.gp_id === null ? null : String(row.gp_id),
          action: 'REVOKE',
        }),
      ],
    );
    await client.query('COMMIT');
    response.status(201).json({ data: revoked.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
});

module.exports = { users, assignments };
