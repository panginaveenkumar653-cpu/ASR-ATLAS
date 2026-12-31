const express = require('express');
const pool = require('../db/pool');
const { HttpError } = require('../errors');
const { assertWorkAccess } = require('../auth/work-access');
const { authenticate, requireRole } = require('../middleware/authenticate');
const { writeAudit } = require('../audit');

const router = express.Router();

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

async function inTransaction(callback) {
  const client = await pool.connect();
  let started = false;
  try {
    await client.query('BEGIN');
    started = true;
    const result = await callback(client);
    await client.query('COMMIT');
    started = false;
    return result;
  } catch (error) {
    if (started) {
      await client.query('ROLLBACK');
    }
    throw error;
  } finally {
    client.release();
  }
}

router.use(authenticate);

router.post('/:id/close', requireRole('FIELD_OFFICER', 'ADMIN'), async (request, response, next) => {
  let issueId;
  let proofFileId;
  let reason;
  try {
    issueId = positiveId(request.params.id, 'id');
    proofFileId = positiveId(request.body && request.body.proofFileId, 'proofFileId');
    reason = request.body && request.body.reason;
    if (reason !== undefined && reason !== null
      && (typeof reason !== 'string' || reason.trim().length > 4000)) {
      throw new HttpError(400, 'reason must be a string of at most 4000 characters');
    }
    reason = reason ? reason.trim() : null;
  } catch (error) {
    next(error);
    return;
  }

  try {
    const issue = await pool.query(
      'SELECT work_id::text AS "workId" FROM issues WHERE id = $1',
      [issueId],
    );
    if (!issue.rowCount) {
      throw new HttpError(404, 'Issue not found');
    }
    const workId = issue.rows[0].workId;
    await assertWorkAccess(
      pool,
      request.user,
      workId,
      {
        write: request.user.role === 'FIELD_OFFICER' || request.user.role === 'EA',
        allowAdmin: request.user.role === 'ADMIN',
      },
    );
    const created = await inTransaction(async (client) => {
      const file = await client.query(
        `SELECT id
         FROM work_files
         WHERE id = $1 AND work_id = $2 AND category = 'CLOSURE_PROOF'`,
        [proofFileId, workId],
      );
      if (!file.rowCount) {
        throw new HttpError(404, 'Closure proof file not found');
      }
      const closure = await client.query(
        `INSERT INTO issue_closures
           (issue_id, closure_proof_file_id, reason, closed_by)
         VALUES ($1, $2, $3, $4)
         RETURNING id::text AS id, created_at AS "closedAt"`,
        [issueId, proofFileId, reason, request.user.id],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'issue_closure',
        entityId: closure.rows[0].id,
        action: 'ISSUE_CLOSED',
        newValues: { issueId, workId, proofFileId, reason },
      });
      return closure.rows[0];
    });
    response.status(201).json({
      data: { ...created, issueId, workId, proofFileId, reason },
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
