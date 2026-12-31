const { HttpError } = require('../errors');
const { scopeFor } = require('./scope-for');

async function assertWorkAccess(pool, user, workId, { allowAdmin = false } = {}) {
  if (allowAdmin && user.role === 'ADMIN') {
    const adminWork = await pool.query('SELECT id FROM works WHERE id = $1', [workId]);
    if (!adminWork.rowCount) {
      throw new HttpError(404, 'Work not found');
    }
    return;
  }
  const scope = scopeFor(user, { workAlias: 'w', parameterIndex: 2 });
  const result = await pool.query(
    `SELECT EXISTS (SELECT 1 FROM works WHERE id = $1) AS record_exists,
            EXISTS (
              SELECT 1 FROM works w
              WHERE w.id = $1 AND ${scope.sql}
            ) AS allowed`,
    [workId, ...scope.values],
  );
  if (!result.rows[0].record_exists) {
    throw new HttpError(404, 'Work not found');
  }
  if (!result.rows[0].allowed) {
    await pool.query(
      `INSERT INTO audit_log (actor_user_id, entity_type, entity_id, action)
       VALUES ($1, 'work', $2, 'ACCESS_DENIED')`,
      [user.id, String(workId)],
    );
    throw new HttpError(403, 'Access denied');
  }
}

module.exports = { assertWorkAccess };
