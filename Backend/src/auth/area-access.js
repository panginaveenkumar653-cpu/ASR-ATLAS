const { HttpError } = require('../errors');

function positiveAreaId(value, label) {
  if (
    (typeof value !== 'string' && typeof value !== 'number')
    || !/^[1-9]\d*$/.test(String(value))
    || !Number.isSafeInteger(Number(value))
  ) {
    throw new HttpError(400, `${label} must be a positive integer`);
  }
  return String(value);
}

async function assertAreaAccess(pool, user, requestedArea) {
  if (!user || !['ADMIN', 'FIELD_OFFICER', 'APPROVER', 'EA', 'AE_AEE', 'DEE', 'EE', 'DISTRICT_OFFICER'].includes(user.role)) {
    throw new HttpError(403, 'Area access denied');
  }
  if (!requestedArea || typeof requestedArea !== 'object') {
    throw new HttpError(400, 'An area target is required');
  }

  const mandalId = requestedArea.mandalId === undefined || requestedArea.mandalId === null
    ? null
    : positiveAreaId(requestedArea.mandalId, 'mandalId');
  const gpId = requestedArea.gpId === undefined || requestedArea.gpId === null
    ? null
    : positiveAreaId(requestedArea.gpId, 'gpId');
  if ((mandalId === null) === (gpId === null)) {
    throw new HttpError(400, 'Provide exactly one of mandalId or gpId');
  }
  if (user.role === 'ADMIN' || user.role === 'DISTRICT_OFFICER') {
    return;
  }

  let targetMandalId = mandalId;
  if (gpId !== null) {
    const gp = await pool.query(
      'SELECT mandal_id::text AS "mandalId" FROM gram_panchayats WHERE id = $1',
      [gpId],
    );
    if (!gp.rowCount) {
      throw new HttpError(404, 'Area not found');
    }
    targetMandalId = gp.rows[0].mandalId;
  }

  const assignment = await pool.query(
    `SELECT 1
     FROM jurisdictions j
     WHERE j.user_id = $1
       AND j.is_test = false
       AND j.valid_from <= CURRENT_TIMESTAMP
       AND (j.valid_to IS NULL OR j.valid_to > CURRENT_TIMESTAMP)
       AND (
         j.gp_id = $2::bigint
         OR (j.mandal_id = $3::bigint AND j.gp_id IS NULL)
       )
     LIMIT 1`,
    [user.id, gpId, targetMandalId],
  );
  if (!assignment.rowCount) {
    await pool.query(
      `INSERT INTO audit_log
         (actor_user_id, entity_type, entity_id, action)
       VALUES ($1, 'area', $2, 'ACCESS_DENIED')`,
      [user.id, gpId ? `gp:${gpId}` : `mandal:${mandalId}`],
    );
    throw new HttpError(403, 'Access denied');
  }
}

module.exports = { assertAreaAccess };
