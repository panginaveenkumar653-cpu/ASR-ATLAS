const express = require('express');
const { createHash, randomUUID } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { z } = require('zod');
const { GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { storageClient } = require('../storage/private-storage');
const pool = require('../db/pool');
const { getConfig, getStorageConfig } = require('../config');
const { HttpError } = require('../errors');
const { authenticate, requireRole } = require('../middleware/authenticate');
const { assertWorkAccess } = require('../auth/work-access');
const { scopeFor } = require('../auth/scope-for');
const { assertAreaAccess } = require('../auth/area-access');
const { writeAudit } = require('../audit');
const { loadFieldSettings } = require('./field-sync');
const {
  getAtlasFilters,
  getAtlasMap,
  getAtlasRecords,
  getAtlasRelease,
  getAtlasSummary,
  openAtlasCsvStream,
  searchAtlas,
} = require('../atlas/service');
const {
  getHabitation,
  getHabitationNearby,
  getHabitationTimeline,
} = require('../habitations/service');
const {
  accessDecisionInputSchema,
  accessDecisionRequestHash,
  nearbyKmSchema,
} = require('../habitations/schema');

const router = express.Router();

const positiveId = z.coerce.number().int().positive();
const uuidSchema = z.string().uuid();
const optionalText = z.string().trim().max(4000).nullable().optional();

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

function zodHttp(error) {
  const issue = error.issues?.[0];
  return new HttpError(
    400,
    issue ? `${issue.path.join('.') || 'input'}: ${issue.message}` : 'Invalid input',
  );
}

function cursorResult(items, total, limit, offset) {
  const nextOffset = offset + items.length;
  return {
    items,
    total,
    nextCursor: nextOffset < total ? String(nextOffset) : null,
  };
}

router.use(authenticate);

router.get('/config', async (_request, response, next) => {
  try {
    const config = getConfig();
    const fieldSettings = await loadFieldSettings();
    const release = await getAtlasRelease();
    response.json({
      data: {
        reportingWeek: {
          timezone: fieldSettings.reportingWeek.timeZone,
          startDay: fieldSettings.reportingWeek.startDay,
          startHour: fieldSettings.reportingWeek.startHour,
          provisional: false,
        },
        gps: {
          poorAccuracyMeters: config.gpsPoorAccuracyMeters,
          viewpointDistanceMeters: fieldSettings.gpsDistanceLimitMeters,
        },
        releaseVersion: release.releaseVersion,
        cutOffUtc: release.cutOffDate,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.get('/filters', async (request, response, next) => {
  try {
    response.json({ data: await getAtlasFilters(request.user) });
  } catch (error) {
    next(error);
  }
});

router.post('/proposals/check', requireRole('EA', 'FIELD_OFFICER', 'DISTRICT_OFFICER', 'ADMIN'), async (request, response, next) => {
  const schema = z.object({
    name: z.string().trim().min(1).max(300),
    gpId: positiveId.optional(),
    mandalId: positiveId.optional(),
    latitude: z.number().finite().min(-90).max(90).optional(),
    longitude: z.number().finite().min(-180).max(180).optional(),
    distanceMeters: z.number().finite().positive().max(50000).optional(),
  }).refine(
    (value) => value.gpId !== undefined || value.mandalId !== undefined,
    'Provide gpId or mandalId',
  );
  let input;
  try {
    input = schema.parse(request.body);
  } catch (error) {
    next(zodHttp(error));
    return;
  }
  try {
    let candidates = [];
    let nameResult = { rows: [] };
    const column = await pool.query(
      `SELECT 1
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'habitations'
         AND column_name = 'name'`,
    );
    if (column.rowCount) {
      nameResult = await pool.query(
        `SELECT id::text AS id
         FROM habitations
         WHERE lower(name) = lower($1)
         LIMIT 20`,
        [input.name],
      );
    }
    response.json({
      data: {
        possibleDuplicates: [
          ...nameResult.rows,
          ...candidates,
        ].filter(
          (row, index, rows) => rows.findIndex((item) => item.id === row.id) === index,
        ),
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/proposals', requireRole('EA', 'FIELD_OFFICER', 'DISTRICT_OFFICER'), async (request, response, next) => {
  const schema = z.object({
    proposalUuid: uuidSchema,
    name: z.string().trim().min(1).max(300).optional(),
    gpId: positiveId.optional(),
    mandalId: positiveId.optional(),
    latitude: z.number().finite().min(-90).max(90).optional(),
    longitude: z.number().finite().min(-180).max(180).optional(),
    reason: z.string().trim().max(4000).optional(),
  }).refine(
    (value) => value.gpId !== undefined || value.mandalId !== undefined,
    'Provide gpId or mandalId',
  ).refine(
    (value) => (
      (value.latitude === undefined && value.longitude === undefined)
      || (value.latitude !== undefined && value.longitude !== undefined)
    ),
    'latitude and longitude must be provided together',
  );
  let input;
  try {
    input = schema.parse(request.body);
  } catch (error) {
    next(zodHttp(error));
    return;
  }
  try {
    if (input.gpId !== undefined) {
      const gp = await pool.query(
        'SELECT mandal_id::text AS mandal_id FROM gram_panchayats WHERE id = $1',
        [input.gpId],
      );
      if (!gp.rowCount) {
        throw new HttpError(404, 'GP not found');
      }
      if (input.mandalId !== undefined && String(input.mandalId) !== gp.rows[0].mandal_id) {
        throw new HttpError(400, 'gpId does not belong to mandalId');
      }
      await assertAreaAccess(pool, request.user, { gpId: String(input.gpId) });
    } else if (input.mandalId !== undefined) {
      await assertAreaAccess(pool, request.user, { mandalId: String(input.mandalId) });
    }
  } catch (error) {
    next(error);
    return;
  }
  try {
    const created = await inTransaction(async (client) => {
      const existing = await client.query(
        'SELECT id::text AS id, proposal_uuid::text AS "proposalUuid", created_at AS "createdAt" FROM habitation_proposals WHERE proposal_uuid = $1',
        [input.proposalUuid],
      );
      if (existing.rowCount) {
        return existing.rows[0];
      }
      const gpId = input.gpId || null;
      if (gpId) {
        const gp = await client.query('SELECT id FROM gram_panchayats WHERE id = $1', [gpId]);
        if (!gp.rowCount) {
          throw new HttpError(404, 'GP not found');
        }
      }
      const location = input.latitude === undefined
        ? null
        : `SRID=4326;POINT(${input.longitude} ${input.latitude})`;
      const result = await client.query(
        `INSERT INTO habitation_proposals
           (proposal_uuid, name, mandal_id, gp_id, location, reason, proposed_by)
         VALUES (
           $1, $2, $3, $4,
           CASE WHEN $5::text IS NULL THEN NULL ELSE ST_GeomFromEWKT($5) END,
           $6, $7
         )
         RETURNING id::text AS id, proposal_uuid::text AS "proposalUuid",
                   created_at AS "createdAt"`,
        [
          input.proposalUuid,
          input.name || null,
          input.mandalId || null,
          gpId,
          location,
          input.reason || null,
          request.user.id,
        ],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'habitation_proposal',
        entityId: result.rows[0].id,
        action: 'PROPOSAL_SUBMITTED',
        newValues: { proposalUuid: input.proposalUuid },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    if (error.code === '23505') {
      next(new HttpError(409, 'Proposal UUID already exists'));
      return;
    }
    next(error);
  }
});

router.get('/proposals', requireRole('AE_AEE', 'APPROVER', 'DEE', 'EE', 'DISTRICT_OFFICER'), async (request, response, next) => {
  const limit = Math.min(100, Math.max(1, Number(request.query.limit || 50)));
  const offset = Math.max(0, Number(request.query.offset || 0));
  const proposalScope = request.user.role === 'DISTRICT_OFFICER'
    ? { sql: 'true', values: [] }
    : {
      sql: `EXISTS (
        SELECT 1
        FROM jurisdictions j
        WHERE j.user_id = $1
          AND j.is_test = false
          AND j.valid_from <= CURRENT_TIMESTAMP
          AND (j.valid_to IS NULL OR j.valid_to > CURRENT_TIMESTAMP)
          AND (
            j.gp_id = p.gp_id
            OR (j.mandal_id = p.mandal_id AND j.gp_id IS NULL)
          )
      )`,
      values: [request.user.id],
    };
  try {
    const [count, rows] = await Promise.all([
      pool.query(
        `SELECT count(*)::text AS total
         FROM habitation_proposals p
         WHERE ${proposalScope.sql}`,
        proposalScope.values,
      ),
      pool.query(
        `SELECT id::text AS id, proposal_uuid::text AS "proposalUuid",
                name, mandal_id::text AS "mandalId",
                gp_id::text AS "gpId", reason, status,
                proposed_by::text AS "proposedBy", created_at AS "createdAt"
         FROM habitation_proposals p
         WHERE ${proposalScope.sql}
         ORDER BY id DESC
         LIMIT $${proposalScope.values.length + 1}
         OFFSET $${proposalScope.values.length + 2}`,
        [...proposalScope.values, limit, offset],
      ),
    ]);
    response.json(cursorResult(rows.rows, Number(count.rows[0].total), limit, offset));
  } catch (error) {
    next(error);
  }
});

router.post('/proposals/:id/decision', requireRole('AE_AEE', 'APPROVER', 'DEE', 'EE', 'DISTRICT_OFFICER'), async (request, response, next) => {
  let proposalId;
  let input;
  try {
    proposalId = String(positiveId.parse(request.params.id));
    input = z.object({
      decision: z.enum(['APPROVED', 'REJECTED']),
      reason: z.string().trim().max(4000).optional(),
    }).parse(request.body);
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  try {
    const proposal = await pool.query(
      `SELECT mandal_id::text AS mandal_id, gp_id::text AS gp_id
       FROM habitation_proposals
       WHERE id = $1`,
      [proposalId],
    );
    if (!proposal.rowCount) {
      throw new HttpError(404, 'Proposal not found');
    }
    if (request.user.role !== 'DISTRICT_OFFICER') {
      const jurisdiction = await pool.query(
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
        [request.user.id, proposal.rows[0].gp_id, proposal.rows[0].mandal_id],
      );
      if (!jurisdiction.rowCount) {
        await pool.query(
          `INSERT INTO audit_log
             (actor_user_id, entity_type, entity_id, action)
           VALUES ($1, 'habitation_proposal', $2, 'ACCESS_DENIED')`,
          [request.user.id, proposalId],
        );
        throw new HttpError(403, 'Access denied');
      }
    }
  } catch (error) {
    next(error);
    return;
  }
  try {
    const created = await inTransaction(async (client) => {
      const proposal = await client.query(
        `SELECT id, status
         FROM habitation_proposals WHERE id = $1 FOR UPDATE`,
        [proposalId],
      );
      if (!proposal.rowCount) {
        throw new HttpError(404, 'Proposal not found');
      }
      if (proposal.rows[0].status !== 'PENDING') {
        throw new HttpError(409, 'Proposal already decided');
      }
      await client.query(
        `INSERT INTO proposal_decisions (proposal_id, decision, reason, decided_by)
         VALUES ($1, $2, $3, $4)`,
        [proposalId, input.decision, input.reason || null, request.user.id],
      );
      await client.query(
        'UPDATE habitation_proposals SET status = $2 WHERE id = $1',
        [proposalId, input.decision],
      );
      const audit = await client.query(
        `INSERT INTO audit_log
           (actor_user_id, entity_type, entity_id, action, new_values)
         VALUES ($1, 'habitation_proposal', $2, 'PROPOSAL_DECIDED', $3::jsonb)
         RETURNING id`,
        [request.user.id, proposalId, JSON.stringify(input)],
      );
      return { id: String(audit.rows[0].id), decision: input.decision };
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/habitations/:id/access-decision', requireRole('EA', 'FIELD_OFFICER', 'AE_AEE', 'APPROVER', 'DEE', 'EE', 'DISTRICT_OFFICER'), async (request, response, next) => {
  let habitationId;
  let input;
  try {
    habitationId = String(positiveId.parse(request.params.id));
    input = accessDecisionInputSchema.parse(request.body);
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  const requestHash = accessDecisionRequestHash(
    input,
    habitationId,
    request.user.id,
  );
  try {
    const habitation = await pool.query(
      `SELECT h.gram_panchayat_id::text AS gp_id,
              gp.mandal_id::text AS mandal_id
       FROM habitations h
       LEFT JOIN gram_panchayats gp ON gp.id = h.gram_panchayat_id
       WHERE h.id = $1 AND h.is_test = false`,
      [habitationId],
    );
    if (!habitation.rowCount) {
      throw new HttpError(404, 'Habitation not found');
    }
    if (habitation.rows[0].gp_id) {
      await assertAreaAccess(pool, request.user, { gpId: habitation.rows[0].gp_id });
    } else if (habitation.rows[0].mandal_id) {
      await assertAreaAccess(pool, request.user, { mandalId: habitation.rows[0].mandal_id });
    } else if (request.user.role !== 'DISTRICT_OFFICER') {
      await pool.query(
        `INSERT INTO audit_log
           (actor_user_id, entity_type, entity_id, action)
         VALUES ($1, 'habitation', $2, 'ACCESS_DENIED')`,
        [request.user.id, habitationId],
      );
      throw new HttpError(403, 'Access denied');
    }
  } catch (error) {
    next(error);
    return;
  }
  try {
    const created = await inTransaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        input.clientDecisionUuid,
      ]);
      const existing = await client.query(
        `SELECT id::text AS id,
                access,
                created_at AS "createdAt",
                request_hash AS "requestHash"
         FROM habitation_access_decisions
         WHERE client_decision_uuid = $1
         FOR UPDATE`,
        [input.clientDecisionUuid],
      );
      if (existing.rowCount) {
        if (existing.rows[0].requestHash?.trim() !== requestHash) {
          throw new HttpError(409, 'Idempotency key was already used with different data');
        }
        return { ...existing.rows[0], replayed: true };
      }
      const habitation = await client.query(
        'SELECT id FROM habitations WHERE id = $1 AND is_test = false',
        [habitationId],
      );
      if (!habitation.rowCount) {
        throw new HttpError(404, 'Habitation not found');
      }
      const gps = input.latitude === undefined
        ? null
        : `SRID=4326;POINT(${input.longitude} ${input.latitude})`;
      const result = await client.query(
        `INSERT INTO habitation_access_decisions
           (habitation_id, access, gps, distance_m, reason, decided_by,
            client_decision_uuid, request_hash)
         VALUES (
           $1, $2,
           CASE WHEN $3::text IS NULL THEN NULL ELSE ST_GeomFromEWKT($3) END,
           $4, $5, $6, $7, $8
         )
         RETURNING id::text AS id,
                   access,
                   created_at AS "createdAt"`,
        [
          habitationId,
          input.access,
          gps,
          input.distanceMeters ?? null,
          input.reason || null,
          request.user.id,
          input.clientDecisionUuid,
          requestHash,
        ],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'habitation_access',
        entityId: habitationId,
        action: 'ACCESS_CONFIRMED',
        newValues: input,
      });
      return { ...result.rows[0], replayed: false };
    });
    const { replayed, ...decision } = created;
    response.status(replayed ? 200 : 201).json({ data: decision });
  } catch (error) {
    next(error);
  }
});

router.post('/works/:id/issues', async (request, response, next) => {
  let workId;
  try {
    workId = String(positiveId.parse(request.params.id));
    await assertWorkAccess(pool, request.user, workId, { write: true });
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  const schema = z.object({
    title: z.string().trim().min(1).max(300),
    description: z.string().trim().max(4000).optional(),
    ownerUserId: positiveId.optional(),
    dueDate: z.string().datetime().nullable().optional(),
  });
  let input;
  try {
    input = schema.parse(request.body);
  } catch (error) {
    next(zodHttp(error));
    return;
  }
  try {
    const created = await inTransaction(async (client) => {
      const result = await client.query(
        `INSERT INTO issues
           (work_id, title, description, owner_user_id, due_date, created_by)
         VALUES ($1, $2, $3, $4, $5::timestamptz::date, $6)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [
          workId,
          input.title,
          input.description || null,
          input.ownerUserId || null,
          input.dueDate || null,
          request.user.id,
        ],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'issue',
        entityId: result.rows[0].id,
        action: 'ISSUE_CREATED',
        newValues: input,
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/issues/:id/close', async (request, response, next) => {
  let issueId;
  let input;
  try {
    issueId = String(positiveId.parse(request.params.id));
    input = z.object({
      closureProofFileId: positiveId.optional(),
      reason: z.string().trim().max(4000).optional(),
    }).parse(request.body);
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  try {
    const created = await inTransaction(async (client) => {
      const issue = await client.query(
        `SELECT i.id, i.work_id
         FROM issues i
         WHERE i.id = $1
         FOR UPDATE OF i`,
        [issueId],
      );
      if (!issue.rowCount) {
        throw new HttpError(404, 'Issue not found');
      }
      await assertWorkAccess(pool, request.user, issue.rows[0].work_id, { write: true });
      if (input.closureProofFileId) {
        const file = await client.query(
          'SELECT id FROM work_files WHERE id = $1 AND work_id = $2',
          [input.closureProofFileId, issue.rows[0].work_id],
        );
        if (!file.rowCount) {
          throw new HttpError(404, 'Closure proof file not found');
        }
      }
      const result = await client.query(
        `INSERT INTO issue_closures
           (issue_id, closure_proof_file_id, reason, closed_by)
         VALUES ($1, $2, $3, $4)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [issueId, input.closureProofFileId || null, input.reason || null, request.user.id],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'issue',
        entityId: issueId,
        action: 'ISSUE_CLOSED',
        newValues: input,
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/works/:id/handover', async (request, response, next) => {
  let workId;
  let input;
  try {
    workId = String(positiveId.parse(request.params.id));
    input = z.object({
      transferDocumentFileId: positiveId,
      transferredOn: z.string().date(),
      notes: z.string().trim().max(4000).optional(),
    }).parse(request.body);
    await assertWorkAccess(pool, request.user, workId, { write: true });
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  if (request.user.role !== 'DISTRICT_OFFICER' && request.user.role !== 'ADMIN') {
    next(new HttpError(403, 'Only a district officer or administrator can record handover'));
    return;
  }
  try {
    const created = await inTransaction(async (client) => {
      const file = await client.query(
        `SELECT id FROM work_files
         WHERE id = $1 AND work_id = $2 AND category = 'CLOSURE_PROOF'`,
        [input.transferDocumentFileId, workId],
      );
      if (!file.rowCount) {
        throw new HttpError(404, 'Transfer document not found');
      }
      const progress = await client.query(
        `SELECT progress_percent
         FROM work_updates
         WHERE work_id = $1
         ORDER BY id DESC LIMIT 1`,
        [workId],
      );
      if (!progress.rowCount || Number(progress.rows[0].progress_percent) !== 100) {
        throw new HttpError(409, 'Work is not at 100 percent');
      }
      const requestRow = await client.query(
        `INSERT INTO handover_requests (work_id, notes, requested_by)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [workId, input.notes || null, request.user.id],
      );
      const handover = await client.query(
        `INSERT INTO handovers
           (request_id, decision, transferred_on, proof_file_id, decided_by)
         VALUES ($1, 'APPROVED', $2, $3, $4)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [
          requestRow.rows[0].id,
          input.transferredOn,
          input.transferDocumentFileId,
          request.user.id,
        ],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'handover',
        entityId: handover.rows[0].id,
        action: 'HANDOVER_RECORDED',
        newValues: input,
      });
      return handover.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.get('/search', async (request, response, next) => {
  try {
    response.json(await searchAtlas(request.query, request.user));
  } catch (error) {
    next(error);
  }
});

router.get('/atlas/map', async (request, response, next) => {
  try {
    const result = await getAtlasMap(request.query, request.user);
    response.set({
      ETag: result.etag,
      'Cache-Control': 'private',
    });
    if (request.get('If-None-Match') === result.etag) {
      response.status(304).end();
      return;
    }
    response.json(result.data);
  } catch (error) {
    next(error);
  }
});

router.get('/atlas/records', async (request, response, next) => {
  try {
    response.json(await getAtlasRecords(request.query, request.user));
  } catch (error) {
    next(error);
  }
});

router.get('/atlas/summary', async (request, response, next) => {
  try {
    response.json({ data: await getAtlasSummary(request.query, request.user) });
  } catch (error) {
    next(error);
  }
});

router.get('/exports/records', async (request, response, next) => {
  let exported;
  try {
    exported = await openAtlasCsvStream(request.query, request.user);
    await writeAudit(pool, {
      actorUserId: request.user.id,
      entityType: 'atlas_export',
      entityId: randomUUID(),
      action: 'ATLAS_RECORDS_EXPORTED',
      newValues: {
        filters: exported.filters,
        total: exported.total,
        format: 'csv',
      },
    });
    response.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="atlas-records.csv"',
      'Cache-Control': 'private, no-store',
    });
    await pipeline(exported.stream, response);
  } catch (error) {
    if (exported) {
      await exported.cancel();
    }
    next(error);
  }
});

router.get('/habitations/:id', async (request, response, next) => {
  let habitationId;
  try {
    habitationId = String(positiveId.parse(request.params.id));
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  try {
    response.json({ data: await getHabitation(habitationId, request.user) });
  } catch (error) {
    next(error);
  }
});

router.get('/habitations/:id/nearby', async (request, response, next) => {
  let habitationId;
  let km;
  try {
    habitationId = String(positiveId.parse(request.params.id));
    km = nearbyKmSchema.parse(request.query.km);
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  try {
    response.json({ data: await getHabitationNearby(habitationId, km, request.user) });
  } catch (error) {
    next(error);
  }
});

router.get('/habitations/:id/timeline', async (request, response, next) => {
  let habitationId;
  try {
    habitationId = String(positiveId.parse(request.params.id));
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  try {
    response.json(await getHabitationTimeline(
      habitationId,
      request.query,
      request.user,
    ));
  } catch (error) {
    next(error);
  }
});

router.get('/damage-records', async (request, response, next) => {
  const limit = Math.min(100, Math.max(1, Number(request.query.limit || 50)));
  const offset = Math.max(0, Number(request.query.offset || 0));
  try {
    const workId = request.query.workId;
    if (workId !== undefined) {
      String(positiveId.parse(workId));
    }
    const scope = scopeFor(request.user, {
      workAlias: 'w',
      parameterIndex: 2,
    });
    const baseValues = [workId ? String(workId) : null, ...scope.values];
    const [count, rows] = await Promise.all([
      pool.query(
        `SELECT count(*)::text AS total
         FROM damage_records d
         JOIN works w ON w.id = d.work_id
         WHERE ($1::bigint IS NULL OR d.work_id = $1)
           AND ${scope.sql}`,
        baseValues,
      ),
      pool.query(
        `SELECT d.id::text AS id, d.work_id::text AS "workId",
                d.stretch, d.passability,
                d.owner_user_id::text AS "ownerUserId",
                d.deadline, d.damage_cost::text AS "damageCost",
                d.reported_by::text AS "reportedBy",
                d.created_at AS "createdAt"
         FROM damage_records d
         JOIN works w ON w.id = d.work_id
         WHERE ($1::bigint IS NULL OR d.work_id = $1)
           AND ${scope.sql}
         ORDER BY d.id DESC
         LIMIT $${baseValues.length + 1} OFFSET $${baseValues.length + 2}`,
        [...baseValues, limit, offset],
      ),
    ]);
    response.json(cursorResult(rows.rows, Number(count.rows[0].total), limit, offset));
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
  }
});

router.post('/damage-records', requireRole('EA', 'FIELD_OFFICER'), async (request, response, next) => {
  let input;
  try {
    input = z.object({
      workId: positiveId,
      stretch: z.string().trim().max(1000).optional(),
      passability: z.string().trim().max(200).optional(),
      ownerUserId: positiveId.optional(),
      deadline: z.string().date().optional(),
      damageCost: z.string().regex(/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/).optional(),
    }).parse(request.body);
    await assertWorkAccess(pool, request.user, String(input.workId), { write: true });
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  try {
    const created = await inTransaction(async (client) => {
      const result = await client.query(
        `INSERT INTO damage_records
           (work_id, stretch, passability, owner_user_id, deadline, damage_cost, reported_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [
          input.workId,
          input.stretch || null,
          input.passability || null,
          input.ownerUserId || null,
          input.deadline || null,
          input.damageCost || null,
          request.user.id,
        ],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'damage_record',
        entityId: result.rows[0].id,
        action: 'DAMAGE_REPORTED',
        newValues: input,
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/damage-records/:id/repair', requireRole('EA', 'FIELD_OFFICER'), async (request, response, next) => {
  let damageId;
  let input;
  try {
    damageId = String(positiveId.parse(request.params.id));
    input = z.object({
      description: z.string().trim().min(1).max(4000),
      proofFileId: positiveId.optional(),
    }).parse(request.body);
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  try {
    const created = await inTransaction(async (client) => {
      const damage = await client.query(
        'SELECT id, work_id FROM damage_records WHERE id = $1',
        [damageId],
      );
      if (!damage.rowCount) {
        throw new HttpError(404, 'Damage record not found');
      }
      await assertWorkAccess(pool, request.user, String(damage.rows[0].work_id), { write: true });
      if (input.proofFileId) {
        const file = await client.query(
          'SELECT id FROM work_files WHERE id = $1 AND work_id = $2',
          [input.proofFileId, damage.rows[0].work_id],
        );
        if (!file.rowCount) {
          throw new HttpError(404, 'Repair proof file not found');
        }
      }
      const result = await client.query(
        `INSERT INTO damage_repair_submissions
           (damage_record_id, description, proof_file_id, submitted_by)
         VALUES ($1, $2, $3, $4)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [damageId, input.description, input.proofFileId || null, request.user.id],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'damage_repair',
        entityId: result.rows[0].id,
        action: 'DAMAGE_REPAIR_SUBMITTED',
        newValues: input,
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/damage-records/:id/verify', requireRole('AE_AEE', 'APPROVER', 'DEE', 'EE', 'DISTRICT_OFFICER'), async (request, response, next) => {
  let damageId;
  let input;
  try {
    damageId = String(positiveId.parse(request.params.id));
    input = z.object({
      repairSubmissionId: positiveId.optional(),
      verified: z.boolean(),
      reason: z.string().trim().max(4000).optional(),
    }).parse(request.body);
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  try {
    const created = await inTransaction(async (client) => {
      const damage = await client.query(
        'SELECT id, work_id FROM damage_records WHERE id = $1',
        [damageId],
      );
      if (!damage.rowCount) {
        throw new HttpError(404, 'Damage record not found');
      }
      await assertWorkAccess(pool, request.user, String(damage.rows[0].work_id));
      const result = await client.query(
        `INSERT INTO damage_repair_verifications
           (damage_record_id, repair_submission_id, verified, reason, verified_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [
          damageId,
          input.repairSubmissionId || null,
          input.verified,
          input.reason || null,
          request.user.id,
        ],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'damage_repair_verification',
        entityId: result.rows[0].id,
        action: 'DAMAGE_REPAIR_VERIFIED',
        newValues: input,
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.get('/data-quality/:check', requireRole('DISTRICT_OFFICER'), async (request, response, next) => {
  const limit = Math.min(100, Math.max(1, Number(request.query.limit || 50)));
  const offset = Math.max(0, Number(request.query.offset || 0));
  const checkName = String(request.params.check).slice(0, 100);
  try {
    const [count, rows] = await Promise.all([
      pool.query(
        'SELECT count(*)::text AS total FROM data_quality_decisions WHERE check_name = $1',
        [checkName],
      ),
      pool.query(
        `SELECT id::text AS id, check_name AS "checkName",
                record_id AS "recordId", decision, reason,
                decided_by::text AS "decidedBy", created_at AS "createdAt"
         FROM data_quality_decisions
         WHERE check_name = $1
         ORDER BY id DESC
         LIMIT $2 OFFSET $3`,
        [checkName, limit, offset],
      ),
    ]);
    response.json(cursorResult(rows.rows, Number(count.rows[0].total), limit, offset));
  } catch (error) {
    next(error);
  }
});

router.get('/works/:id/money', async (request, response, next) => {
  let workId;
  try {
    workId = String(positiveId.parse(request.params.id));
    await assertWorkAccess(pool, request.user, workId);
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  try {
    const result = await pool.query(
      `SELECT b.id::text AS "billId",
              b.claim_amount::text AS "claimAmount",
              latest.state,
              latest.net_amount_passed::text AS "netAmountPassed",
              COALESCE(paid.total, 0)::text AS "paidAmount",
              CASE
                WHEN latest.state = 'CERTIFIED'
                  THEN (latest.net_amount_passed - COALESCE(paid.total, 0))::text
                ELSE NULL
              END AS "pendingCertifiedPayment",
              CASE
                WHEN latest.state IS NULL OR latest.state IN ('DRAFT', 'SUBMITTED')
                  THEN b.claim_amount::text
                ELSE '0.00'
              END AS "uncertifiedClaim"
       FROM bills b
       LEFT JOIN LATERAL (
         SELECT state, net_amount_passed
         FROM bill_events
         WHERE bill_id = b.id
         ORDER BY id DESC LIMIT 1
       ) latest ON true
       LEFT JOIN LATERAL (
         SELECT sum(amount) AS total
         FROM payments
         WHERE bill_id = b.id
       ) paid ON true
       WHERE b.work_id = $1
       ORDER BY b.id DESC`,
      [workId],
    );
    response.json(cursorResult(result.rows, result.rows.length, 50, 0));
  } catch (error) {
    next(error);
  }
});

router.get('/works/:id/officers', async (request, response, next) => {
  let workId;
  try {
    workId = String(positiveId.parse(request.params.id));
    await assertWorkAccess(pool, request.user, workId);
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  try {
    const result = await pool.query(
      `WITH ranked AS (
         SELECT work_id, user_id, action,
                created_at,
                row_number() OVER (
                  PARTITION BY work_id, user_id ORDER BY id DESC
                ) AS position
         FROM officer_assignments
         WHERE work_id = $1
       )
       SELECT u.id::text AS id, u.full_name AS "fullName", u.phone,
              r.code AS role, ranked.created_at AS "assignedAt"
       FROM ranked
       JOIN users u ON u.id = ranked.user_id
       JOIN roles r ON r.id = u.role_id
       WHERE ranked.position = 1 AND ranked.action = 'GRANT'
       ORDER BY u.id`,
      [workId],
    );
    response.json(cursorResult(result.rows, result.rows.length, 50, 0));
  } catch (error) {
    next(error);
  }
});

router.get('/works/:id/reports', async (request, response, next) => {
  let workId;
  try {
    workId = String(positiveId.parse(request.params.id));
    await assertWorkAccess(pool, request.user, workId);
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  const limit = Math.min(100, Math.max(1, Number(request.query.limit || 50)));
  const offset = Math.max(0, Number(request.query.offset || 0));
  try {
    const [count, rows] = await Promise.all([
      pool.query('SELECT count(*)::text AS total FROM field_reports WHERE work_id = $1', [workId]),
      pool.query(
        `SELECT report_uuid::text AS "reportUuid",
                status, viewpoint_id::text AS "viewpointId",
                submitted_by::text AS "submittedBy",
                device_time AS "deviceTime", server_time AS "serverTime",
                gps_accuracy_meters::text AS "gpsAccuracyMeters",
                compass_degrees::text AS "compassDegrees",
                gps_distance_meters::text AS "gpsDistanceMeters",
                gps_flag AS "gpsFlag", stage, quantities,
                progress_percent::text AS "progressPercent",
                expenditure::text AS expenditure,
                work_done AS "workDone", bottleneck,
                next_action AS "nextAction",
                no_change_reason AS "noChangeReason",
                supersedes_report_uuid::text AS "supersedesReportUuid",
                created_at AS "createdAt"
         FROM field_reports
         WHERE work_id = $1
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [workId, limit, offset],
      ),
    ]);
    response.json(cursorResult(rows.rows, Number(count.rows[0].total), limit, offset));
  } catch (error) {
    next(error);
  }
});

router.get('/works/:id/viewpoints', async (request, response, next) => {
  let workId;
  try {
    workId = String(positiveId.parse(request.params.id));
    await assertWorkAccess(pool, request.user, workId);
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  try {
    const result = await pool.query(
      `SELECT id::text AS id, name, description,
              ST_AsGeoJSON(location)::json AS location,
              CASE WHEN building_point IS NULL THEN NULL
                   ELSE ST_AsGeoJSON(building_point)::json END AS "buildingPoint",
              CASE WHEN road_line IS NULL THEN NULL
                   ELSE ST_AsGeoJSON(road_line)::json END AS "roadLine",
              compass_degrees::text AS "compassDegrees",
              active_from AS "activeFrom", active_to AS "activeTo"
       FROM fixed_viewpoints
       WHERE work_id = $1 AND active_to IS NULL
       ORDER BY id`,
      [workId],
    );
    response.json(cursorResult(result.rows, result.rows.length, 50, 0));
  } catch (error) {
    next(error);
  }
});

router.post('/data-quality/:check/:id/decision', requireRole('DISTRICT_OFFICER'), async (request, response, next) => {
  let input;
  try {
    input = z.object({
      decision: z.enum(['CONFIRMED', 'REJECTED', 'NEEDS_REVIEW']),
      reason: z.string().trim().max(4000).optional(),
    }).parse(request.body);
  } catch (error) {
    next(zodHttp(error));
    return;
  }
  const checkName = String(request.params.check).slice(0, 100);
  const recordId = String(request.params.id).slice(0, 100);
  try {
    const created = await inTransaction(async (client) => {
      const result = await client.query(
        `INSERT INTO data_quality_decisions
           (check_name, record_id, decision, reason, decided_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [checkName, recordId, input.decision, input.reason || null, request.user.id],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'data_quality',
        entityId: `${checkName}:${recordId}`,
        action: 'DATA_QUALITY_DECIDED',
        newValues: input,
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.get('/photos/:id/url', async (request, response, next) => {
  let photoId;
  try {
    photoId = String(positiveId.parse(request.params.id));
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  try {
    const file = await pool.query(
      `SELECT wf.work_id::text AS "workId", wf.object_key,
              wf.original_filename, wf.media_type
       FROM field_photos fp
       JOIN work_files wf ON wf.id = fp.work_file_id
       WHERE fp.id = $1`,
      [photoId],
    );
    if (!file.rowCount) {
      throw new HttpError(404, 'Photo not found');
    }
    await assertWorkAccess(pool, request.user, file.rows[0].workId);
    const storage = getStorageConfig();
    const url = await getSignedUrl(
      storageClient(),
      new GetObjectCommand({
        Bucket: storage.bucket,
        Key: file.rows[0].object_key,
        ResponseContentType: file.rows[0].media_type,
        ResponseContentDisposition: `inline; filename*=UTF-8''${encodeURIComponent(file.rows[0].original_filename)}`,
      }),
      { expiresIn: 300 },
    );
    response.set('Cache-Control', 'no-store');
    response.json({
      data: {
        url,
        expiresIn: 300,
        mediaType: file.rows[0].media_type,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.get('/ai-comparisons/:id', async (request, response, next) => {
  let comparisonId;
  try {
    comparisonId = String(positiveId.parse(request.params.id));
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  try {
    const result = await pool.query(
      `SELECT id::text AS id, work_id::text AS "workId",
              viewpoint_id::text AS "viewpointId",
              status, provider, model, model_version AS "modelVersion",
              result, gap_days AS "gapDays", error_code AS "errorCode",
              completed_at AS "completedAt", created_at AS "createdAt"
       FROM field_ai_comparisons
       WHERE id = $1`,
      [comparisonId],
    );
    if (!result.rowCount) {
      throw new HttpError(404, 'AI comparison not found');
    }
    await assertWorkAccess(pool, request.user, result.rows[0].workId);
    response.json({ data: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

router.post('/ai-comparisons/:id/decision', requireRole('EA', 'FIELD_OFFICER'), async (request, response, next) => {
  let comparisonId;
  let input;
  try {
    comparisonId = String(positiveId.parse(request.params.id));
    input = z.object({
      engineerDecision: z.enum([
        'confirmed',
        'disputed',
        'inspection_requested',
        'quantity_corrected',
      ]),
      correctedProgressPercent: z.string().regex(/^(?:0|[1-9]\d{0,2})(?:\.\d{1,2})?$/).optional(),
      comment: z.string().trim().max(4000).optional(),
    }).parse(request.body);
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  try {
    const created = await inTransaction(async (client) => {
      const comparison = await client.query(
        'SELECT id, work_id FROM field_ai_comparisons WHERE id = $1',
        [comparisonId],
      );
      if (!comparison.rowCount) {
        throw new HttpError(404, 'AI comparison not found');
      }
      await assertWorkAccess(pool, request.user, String(comparison.rows[0].work_id), { write: true });
      const result = await client.query(
        `INSERT INTO field_ai_human_decisions
           (comparison_id, work_id, engineer_decision,
            corrected_progress_percent, comment, decided_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [
          comparisonId,
          comparison.rows[0].work_id,
          input.engineerDecision,
          input.correctedProgressPercent || null,
          input.comment || null,
          request.user.id,
        ],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'field_ai_comparison',
        entityId: comparisonId,
        action: 'ENGINEER_AI_DECISION',
        newValues: input,
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.get('/reviews/:reportId', requireRole('AE_AEE', 'DEE', 'EE'), async (request, response, next) => {
  let reportId;
  try {
    reportId = uuidSchema.parse(request.params.reportId);
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  try {
    const report = await pool.query(
      `SELECT id::text AS id, report_uuid::text AS "reportUuid",
              work_id::text AS "workId", status,
              viewpoint_id::text AS "viewpointId",
              submitted_by::text AS "submittedBy",
              device_time AS "deviceTime", server_time AS "serverTime",
              stage, quantities, progress_percent::text AS "progressPercent",
              expenditure::text AS expenditure, work_done AS "workDone",
              bottleneck, next_action AS "nextAction",
              no_change_reason AS "noChangeReason", work_status AS "workStatus",
              halted_reason AS "haltedReason",
              action_owner_id::text AS "actionOwnerId",
              week_start AS "weekStart", week_end AS "weekEnd",
              device_time_zone AS "timeZone", next_visit_date AS "nextVisitDate",
              gps_flag AS "gpsFlag",
              gps_distance_meters::text AS "gpsDistanceMeters",
              gps_accuracy_meters::text AS "gpsAccuracyMeters",
              CASE WHEN gps IS NULL THEN NULL
                   ELSE ST_AsGeoJSON(gps, 6, 0)::jsonb END AS coordinates,
              photo_uuids AS "photoUuids",
              review_flags AS "reviewFlags", created_at AS "createdAt"
       FROM field_reports
       WHERE report_uuid = $1`,
      [reportId],
    );
    if (!report.rowCount) {
      throw new HttpError(404, 'Field report not found');
    }
    await assertWorkAccess(pool, request.user, report.rows[0].workId);
    const currentReport = report.rows[0];
    if (currentReport.status === 'submitted' || currentReport.status === 'under_review') {
      currentReport.status = 'Reported, awaiting review';
    }
    const [previous, photos, decisions] = await Promise.all([
      pool.query(
        `SELECT report_uuid::text AS "reportUuid",
                stage, quantities, progress_percent::text AS "progressPercent",
                expenditure::text AS expenditure, work_done AS "workDone",
                bottleneck, next_action AS "nextAction", work_status AS "workStatus"
         FROM field_reports
         WHERE work_id = $1
           AND status = 'accepted'
           AND (
             device_time < $2
             OR (device_time = $2 AND id < $3)
           )
         ORDER BY device_time DESC, created_at DESC, id DESC
         LIMIT 1`,
        [currentReport.workId, currentReport.deviceTime, currentReport.id],
      ),
      pool.query(
        `SELECT fp.id::text AS id, fp.client_photo_uuid::text AS "photoUuid",
                fp.viewpoint_id::text AS "viewpointId", fv.name AS viewpoint,
                fp.captured_device_time AS "capturedAt",
                fp.server_received_at AS "receivedAt",
                fp.gps_flag AS "gpsFlag",
                fp.gps_distance_meters::text AS "gpsDistanceMeters",
                fp.gps_accuracy_meters::text AS "gpsAccuracyMeters",
                fp.heading_degrees::text AS "headingDegrees",
                fp.gps IS NOT NULL AS "hasGps",
                CASE WHEN fp.gps IS NULL THEN NULL
                     ELSE ST_AsGeoJSON(fp.gps, 6, 0)::jsonb END AS coordinates,
                fp.status, fp.checks,
                CASE WHEN baseline.id IS NULL THEN NULL
                     ELSE jsonb_build_object(
                       'id', baseline.id::text,
                       'photoUuid', baseline.photo_uuid::text,
                       'capturedAt', baseline.captured_at,
                       'gapDays', EXTRACT(EPOCH FROM (
                         fp.captured_device_time - baseline.captured_at
                       )) / 86400.0
                     )
                END AS "lastAcceptedPhoto"
         FROM field_photos fp
         LEFT JOIN fixed_viewpoints fv ON fv.id = fp.viewpoint_id
         LEFT JOIN LATERAL (
           SELECT prior.id, prior.client_photo_uuid AS photo_uuid,
                  prior.captured_device_time AS captured_at
           FROM field_photos prior
           JOIN field_reports accepted_report
             ON accepted_report.report_uuid = prior.report_uuid
            AND accepted_report.status = 'accepted'
           WHERE prior.work_id = fp.work_id
             AND prior.viewpoint_id = fp.viewpoint_id
             AND prior.id <> fp.id
             AND (
               prior.captured_device_time < fp.captured_device_time
               OR (
                 prior.captured_device_time = fp.captured_device_time
                 AND prior.id < fp.id
               )
             )
           ORDER BY prior.captured_device_time DESC, prior.id DESC
           LIMIT 1
         ) baseline ON true
         WHERE fp.report_uuid = $1
         ORDER BY fp.captured_device_time, fp.id`,
        [reportId],
      ),
      pool.query(
        `SELECT id::text AS id, decision, reason, deadline,
                decided_by::text AS "decidedBy", created_at AS "createdAt"
         FROM field_review_decisions
         WHERE report_uuid = $1
         ORDER BY id DESC`,
        [reportId],
      ),
    ]);
    const reportFields = [
      'stage',
      'quantities',
      'progressPercent',
      'expenditure',
      'workDone',
      'bottleneck',
      'nextAction',
      'workStatus',
    ];
    const priorReport = previous.rows[0] || null;
    const changes = priorReport
      ? reportFields
        .filter((field) => JSON.stringify(currentReport[field] ?? null)
          !== JSON.stringify(priorReport[field] ?? null))
        .map((field) => ({
          field,
          previousValue: priorReport[field] ?? null,
          currentValue: currentReport[field] ?? null,
        }))
      : [];
    response.json({
      data: {
        report: currentReport,
        changesSinceLastAccepted: {
          previousReportUuid: priorReport?.reportUuid || null,
          changes,
        },
        photos: photos.rows,
        decisions: decisions.rows,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/reviews/:reportId/decision', requireRole('AE_AEE', 'DEE', 'EE'), async (request, response, next) => {
  let reportId;
  let input;
  try {
    reportId = uuidSchema.parse(request.params.reportId);
    input = z.object({
      decision: z.enum(['accepted', 'returned']),
      reason: z.string().trim().max(4000).optional(),
      deadline: z.string().datetime().optional(),
    }).parse(request.body);
    if (input.decision === 'returned' && (!input.reason || !input.deadline)) {
      throw new HttpError(400, 'A returned report requires reason and deadline');
    }
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  try {
    const result = await inTransaction(async (client) => {
      const report = await client.query(
        `SELECT id::text AS id, work_id::text AS "workId",
                submitted_by::text AS "submittedBy", device_time AS "deviceTime",
                stage, progress_percent::text AS "progressPercent",
                work_status AS "workStatus"
         FROM field_reports
         WHERE report_uuid = $1
         FOR UPDATE`,
        [reportId],
      );
      if (!report.rowCount) {
        throw new HttpError(404, 'Field report not found');
      }
      await assertWorkAccess(client, request.user, report.rows[0].workId);
      if (report.rows[0].submittedBy === request.user.id) {
        throw new HttpError(403, 'An engineer cannot review their own report');
      }
      const existing = await client.query(
        `SELECT id::text AS id, decision, reason, deadline,
                decided_by::text AS "decidedBy", created_at AS "createdAt"
         FROM field_review_decisions
         WHERE report_uuid = $1
         ORDER BY id DESC
         LIMIT 1`,
        [reportId],
      );
      if (existing.rowCount) {
        return { conflict: true, decision: existing.rows[0] };
      }
      if (input.decision === 'accepted') {
        const reportHashes = await client.query(
          `SELECT DISTINCT btrim(sha256) AS sha256
           FROM field_photos
           WHERE report_uuid = $1
           ORDER BY sha256`,
          [reportId],
        );
        for (const hash of reportHashes.rows) {
          await client.query(
            'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
            [`photo-sha256:${hash.sha256}`],
          );
        }
        const duplicates = await client.query(
          `SELECT duplicate.client_photo_uuid::text AS "duplicatePhotoUuid",
                  source.client_photo_uuid::text AS "sourcePhotoUuid"
           FROM field_photos source
           JOIN field_photos duplicate
             ON duplicate.sha256 = source.sha256
            AND duplicate.id <> source.id
           WHERE source.report_uuid = $1
           ORDER BY source.id, duplicate.id`,
          [reportId],
        );
        if (duplicates.rowCount) {
          throw new HttpError(409, 'Report contains exact duplicate photos');
        }
      }
      const result = await client.query(
        `INSERT INTO field_review_decisions
           (report_uuid, report_id, work_id, decision, reason, deadline, decided_by)
         VALUES ($1, $1, $2, $3, $4, $5, $6)
         RETURNING id::text AS id, decision, reason, deadline,
                   decided_by::text AS "decidedBy", created_at AS "createdAt"`,
        [
          reportId,
          report.rows[0].workId,
          input.decision,
          input.reason || null,
          input.deadline || null,
          request.user.id,
        ],
      );
      await client.query(
        `UPDATE field_reports
         SET status = $2
         WHERE report_uuid = $1`,
        [reportId, input.decision],
      );
      let workUpdated = false;
      if (input.decision === 'accepted') {
        const work = await client.query(
          `SELECT current_last_update AS "lastUpdate",
                  current_report_id::text AS "reportId"
           FROM works
           WHERE id = $1
           FOR UPDATE`,
          [report.rows[0].workId],
        );
        const current = work.rows[0];
        const newTime = new Date(report.rows[0].deviceTime).getTime();
        const oldTime = current.lastUpdate
          ? new Date(current.lastUpdate).getTime()
          : null;
        const newer = oldTime === null
          || newTime > oldTime
          || (
            newTime === oldTime
            && BigInt(report.rows[0].id) > BigInt(current.reportId || 0)
          );
        if (newer) {
          await client.query(
            `UPDATE works
             SET current_stage = $2,
                 current_progress_percent = $3,
                 current_status = $4,
                 current_last_update = $5,
                 current_report_id = $6,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [
              report.rows[0].workId,
              report.rows[0].stage,
              report.rows[0].progressPercent,
              report.rows[0].workStatus,
              report.rows[0].deviceTime,
              report.rows[0].id,
            ],
          );
          workUpdated = true;
        }
      }
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'field_report',
        entityId: reportId,
        action: 'FIELD_REPORT_REVIEWED',
        newValues: input,
      });
      return {
        conflict: false,
        decision: result.rows[0],
        workId: report.rows[0].workId,
        workUpdated,
      };
    });
    if (result.conflict) {
      response.status(409).json({
        error: 'Report already has a decision',
        data: { decision: result.decision },
      });
      return;
    }
    try {
      await pool.query(
        `SELECT pg_notify('asr_field_events', $1)`,
        [JSON.stringify({
          eventType: 'field_report.review_decided',
          workId: result.workId,
          reportId,
          decision: result.decision.decision,
          workUpdated: result.workUpdated,
        })],
      );
    } catch (error) {
      console.error('Failed to publish field report review event', {
        reportId,
        error: error.message,
      });
    }
    response.status(201).json({ data: result.decision });
  } catch (error) {
    next(error);
  }
});

router.get('/field/my-round', requireRole('EA', 'FIELD_OFFICER'), async (request, response, next) => {
  try {
    const scope = scopeFor(request.user);
    const works = await pool.query(
      `SELECT w.id::text AS id,
              COALESCE(w.work_number, 'Not recorded') AS "workNumber",
              COALESCE(w.name, 'Not recorded') AS "workName",
              COALESCE(w.source_status, 'Not recorded') AS status
       FROM works w
       WHERE ${scope.sql}
       ORDER BY w.id`,
      scope.values,
    );
    response.json(cursorResult(works.rows, works.rows.length, works.rows.length || 50, 0));
  } catch (error) {
    next(error);
  }
});

router.post('/field/reports', requireRole('EA', 'FIELD_OFFICER'), async (request, response, next) => {
  let input;
  try {
    input = z.object({
      workId: positiveId,
      viewpointId: positiveId,
      client_report_uuid: uuidSchema,
      supersedesReportUuid: uuidSchema.optional(),
      deviceTime: z.string().datetime(),
      gps: z.object({
        latitude: z.number().finite().min(-90).max(90),
        longitude: z.number().finite().min(-180).max(180),
      }).optional(),
      gpsAccuracyMeters: z.string().regex(/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/).optional(),
      compassDegrees: z.number().finite().min(0).max(359.99).optional(),
      stage: z.string().trim().max(200).optional(),
      quantities: z.record(z.unknown()).optional(),
      progressPercent: z.string().regex(/^(?:0|[1-9]\d{0,2})(?:\.\d{1,2})?$/).optional(),
      expenditure: z.string().regex(/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/).optional(),
      workDone: z.string().trim().max(4000).optional(),
      bottleneck: z.string().trim().max(4000).optional(),
      nextAction: z.string().trim().max(4000).optional(),
      noChangeReason: z.string().trim().max(4000).optional(),
    }).parse(request.body);
  } catch (error) {
    next(error instanceof z.ZodError ? zodHttp(error) : error);
    return;
  }
  try {
    await assertWorkAccess(pool, request.user, String(input.workId), { write: true });
  } catch (error) {
    next(error);
    return;
  }
  try {
    const created = await inTransaction(async (client) => {
      const existing = await client.query(
        `SELECT id::text AS id,
                report_uuid::text AS "client_report_uuid",
                work_id::text AS "workId",
                created_at AS "createdAt"
         FROM field_reports
         WHERE report_uuid = $1`,
        [input.client_report_uuid],
      );
      if (existing.rowCount) {
        if (existing.rows[0].workId !== String(input.workId)) {
          throw new HttpError(409, 'Client report UUID already exists');
        }
        return existing.rows[0];
      }
      const viewpoint = await client.query(
        `SELECT id FROM fixed_viewpoints
         WHERE id = $1 AND work_id = $2 AND active_to IS NULL
         FOR KEY SHARE`,
        [input.viewpointId, input.workId],
      );
      if (!viewpoint.rowCount) {
        throw new HttpError(404, 'Fixed viewpoint not found');
      }
      if (input.supersedesReportUuid) {
        const superseded = await client.query(
          `SELECT id
           FROM field_reports
           WHERE report_uuid = $1
             AND work_id = $2
             AND status = 'returned'
           FOR KEY SHARE`,
          [input.supersedesReportUuid, input.workId],
        );
        if (!superseded.rowCount) {
          throw new HttpError(409, 'supersedesReportUuid must reference a returned report');
        }
      }
      const gps = input.gps
        ? `SRID=4326;POINT(${input.gps.longitude} ${input.gps.latitude})`
        : null;
      let gpsFlag = 'unknown';
      let gpsDistance = null;
      if (gps) {
        const config = getConfig();
        if (!input.gpsAccuracyMeters || Number(input.gpsAccuracyMeters) > config.gpsPoorAccuracyMeters) {
          gpsFlag = 'poor_accuracy';
        }
        const target = await client.query(
          `SELECT building_point, road_line
           FROM fixed_viewpoints
           WHERE id = $1`,
          [input.viewpointId],
        );
        const targetRow = target.rows[0];
        if (!targetRow.building_point && !targetRow.road_line) {
          gpsFlag = 'no_fixed_point';
        } else {
          const targetExpression = targetRow.building_point
            ? 'ST_Transform(fv.building_point, 3857)'
            : 'ST_Transform(ST_ClosestPoint(fv.road_line, ST_GeomFromEWKT($2)), 3857)';
          const distance = await client.query(
            `SELECT ST_Distance(
               ST_Transform(ST_GeomFromEWKT($2), 3857),
               ${targetExpression}
             )::double precision AS meters
             FROM fixed_viewpoints fv
             WHERE fv.id = $1`,
            [input.viewpointId, gps],
          );
          gpsDistance = Number(distance.rows[0].meters).toFixed(2);
          if (gpsFlag !== 'poor_accuracy') {
            gpsFlag = Number(gpsDistance) <= config.viewpointDistanceMeters
              ? 'within_distance'
              : 'out_of_range';
          }
        }
      }
      const result = await client.query(
        `INSERT INTO field_reports
           (report_uuid, work_id, viewpoint_id, submitted_by, device_time,
            gps, gps_accuracy_meters, compass_degrees, stage, quantities,
            progress_percent, expenditure, work_done, bottleneck, next_action,
            no_change_reason, gps_distance_meters, gps_flag, supersedes_report_uuid)
         VALUES (
           $1, $2, $3, $4, $5,
           CASE WHEN $6::text IS NULL THEN NULL ELSE ST_GeomFromEWKT($6) END,
           $7, $8, $9, $10::jsonb,
           $11, $12, $13, $14, $15, $16, $17, $18, $19
         )
         RETURNING id::text AS id,
                   report_uuid::text AS "client_report_uuid",
                   gps_flag AS "gpsFlag",
                   gps_distance_meters::text AS "gpsDistanceMeters",
                   created_at AS "createdAt"`,
        [
          input.client_report_uuid,
          input.workId,
          input.viewpointId,
          request.user.id,
          input.deviceTime,
          gps,
          input.gpsAccuracyMeters || null,
          input.compassDegrees || null,
          input.stage || null,
          input.quantities ? JSON.stringify(input.quantities) : null,
          input.progressPercent || null,
          input.expenditure || null,
          input.workDone || null,
          input.bottleneck || null,
          input.nextAction || null,
          input.noChangeReason || null,
          gpsDistance,
          gpsFlag,
          input.supersedesReportUuid || null,
        ],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'field_report',
        entityId: result.rows[0].id,
        action: 'FIELD_REPORT_SUBMITTED',
        newValues: {
          client_report_uuid: input.client_report_uuid,
          workId: input.workId,
          viewpointId: input.viewpointId,
        },
      });
      await client.query(
        `SELECT pg_notify('asr_field_events', $1)`,
        [JSON.stringify({
          eventType: 'field_report.created',
          workId: String(input.workId),
          reportUuid: input.client_report_uuid,
          status: 'submitted',
        })],
      );
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.put(
  '/field/photos',
  requireRole('EA', 'FIELD_OFFICER'),
  express.raw({ type: () => true, limit: 25 * 1024 * 1024 }),
  async (request, response, next) => {
    let workId;
    let viewpointId;
    let reportUuid;
    let photoUuid;
    try {
      workId = String(positiveId.parse(request.get('x-work-id')));
      viewpointId = String(positiveId.parse(request.get('x-viewpoint-id')));
      reportUuid = uuidSchema.parse(request.get('x-client-report-uuid'));
      photoUuid = uuidSchema.parse(request.get('x-client-photo-uuid'));
      await assertWorkAccess(pool, request.user, workId, { write: true });
    } catch (error) {
      next(error instanceof z.ZodError ? zodHttp(error) : error);
      return;
    }
    const mediaType = (request.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const filename = request.get('x-file-name');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mediaType)) {
      next(new HttpError(415, 'Only JPEG, PNG, and WebP photos are accepted'));
      return;
    }
    if (!Buffer.isBuffer(request.body) || request.body.length < 1 || request.body.length > 25 * 1024 * 1024) {
      next(new HttpError(400, 'Photo body must contain 1 to 25 MiB'));
      return;
    }
    const sha256 = createHash('sha256').update(request.body).digest('hex');
    const objectKey = `field/${workId}/${randomUUID()}`;
    let uploaded = false;
    try {
      const created = await inTransaction(async (client) => {
        const duplicate = await client.query(
          'SELECT id FROM field_photos WHERE phone_photo_uuid = $1 OR sha256 = $2',
          [photoUuid, sha256],
        );
        if (duplicate.rowCount) {
          throw new HttpError(409, 'Photo UUID or identical photo already exists');
        }
        const viewpoint = await client.query(
          'SELECT id FROM fixed_viewpoints WHERE id = $1 AND work_id = $2',
          [viewpointId, workId],
        );
        if (!viewpoint.rowCount) {
          throw new HttpError(404, 'Fixed viewpoint not found');
        }
        const storage = getStorageConfig();
        await storageClient().send(new PutObjectCommand({
          Bucket: storage.bucket,
          Key: objectKey,
          Body: request.body,
          ContentType: mediaType,
        }));
        uploaded = true;
        const file = await client.query(
          `INSERT INTO work_files
             (work_id, object_key, original_filename, media_type, size_bytes, category, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, 'PHOTO', $6)
           RETURNING id::text AS id`,
          [
            workId,
            objectKey,
            typeof filename === 'string' && filename.trim() ? filename.trim() : 'field-photo',
            mediaType,
            request.body.length,
            request.user.id,
          ],
        );
        const photo = await client.query(
          `INSERT INTO field_photos
             (phone_photo_uuid, report_uuid, work_id, viewpoint_id, work_file_id,
              submitted_by, sha256)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id::text AS id,
                     phone_photo_uuid::text AS "client_photo_uuid",
                     report_uuid::text AS "client_report_uuid",
                     sha256,
                     created_at AS "createdAt"`,
          [photoUuid, reportUuid, workId, viewpointId, file.rows[0].id, request.user.id, sha256],
        );
        await client.query(
          'INSERT INTO field_photo_jobs (photo_id) VALUES ($1)',
          [photo.rows[0].id],
        );
        await writeAudit(client, {
          actorUserId: request.user.id,
          entityType: 'field_photo',
          entityId: photo.rows[0].id,
          action: 'FIELD_PHOTO_UPLOADED',
          newValues: { workId, viewpointId, reportUuid, photoUuid, sha256 },
        });
        return photo.rows[0];
      });
      response.status(201).json({ data: created });
    } catch (error) {
      next(error);
    }
  },
);

module.exports = router;
