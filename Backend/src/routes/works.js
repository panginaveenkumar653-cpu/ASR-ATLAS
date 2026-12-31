const { randomUUID } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const express = require('express');
const { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');
const pool = require('../db/pool');
const { getStorageConfig } = require('../config');
const { HttpError } = require('../errors');
const { assertWorkAccess } = require('../auth/work-access');
const { scopeFor } = require('../auth/scope-for');
const { parseSharedFilters, buildSharedWhere } = require('../filters/shared-filters');
const { writeAudit, writeCorrection } = require('../audit');
const { authenticate, requireRole } = require('../middleware/authenticate');
const { storageClient } = require('../storage/private-storage');
const {
  appStatus,
  buildBrief,
  decimalCents,
  summarizeMoney,
} = require('./work-file-logic');

const router = express.Router();
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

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

function optionalText(value, label, maxLength = 4000) {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string' || value.trim().length > maxLength) {
    throw new HttpError(400, `${label} must be a string of at most ${maxLength} characters`);
  }
  return value.trim() || null;
}

function requiredText(value, label, maxLength = 4000) {
  const text = optionalText(value, label, maxLength);
  if (!text) {
    throw new HttpError(400, `${label} is required`);
  }
  return text;
}

function optionalDate(value, label, required = false) {
  if (value === undefined || value === null || value === '') {
    if (required) {
      throw new HttpError(400, `${label} is required`);
    }
    return null;
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new HttpError(400, `${label} must be a real date in YYYY-MM-DD format`);
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, `${label} must be a real date in YYYY-MM-DD format`);
  }
  return value;
}

function money(value, label, { required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) {
      throw new HttpError(400, `${label} is required as a decimal string`);
    }
    return null;
  }
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,12})(?:\.\d{1,2})?$/.test(value)) {
    throw new HttpError(400, `${label} must be a non-negative decimal string with at most 2 decimals`);
  }
  return value;
}

function progress(value) {
  if (value === undefined || value === null) {
    return null;
  }
  if (
    typeof value !== 'string'
    || !/^(?:0|[1-9]\d{0,2})(?:\.\d{1,2})?$/.test(value)
    || Number(value) > 100
  ) {
    throw new HttpError(400, 'progressPercent must be a decimal string from 0 to 100 with at most 2 decimals');
  }
  return value;
}

function optionalUserId(value, label) {
  return value === undefined || value === null || value === ''
    ? null
    : positiveId(value, label);
}

function matchesFileSignature(buffer, mediaType) {
  if (mediaType === 'image/jpeg') {
    return buffer.length >= 3
      && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mediaType === 'image/png') {
    return buffer.length >= 8
      && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (mediaType === 'image/webp') {
    return buffer.length >= 12
      && buffer.toString('ascii', 0, 4) === 'RIFF'
      && buffer.toString('ascii', 8, 12) === 'WEBP';
  }
  if (mediaType === 'application/pdf') {
    return buffer.length >= 5 && buffer.toString('ascii', 0, 5) === '%PDF-';
  }
  return false;
}

function buildWorkQuery(filters, user, pagination) {
  const filter = buildSharedWhere(filters, {
    mandalId: 'hl.mandal_id',
    gpId: 'hl.gp_id',
    departmentId: 'w.department_id',
    workTypeId: 'w.work_type_id',
    grantId: 'w.grant_id',
    year: 'w.work_year',
    contractorId: 'w.contractor_id',
    officerId: 'oa.user_id',
    status: 'w.source_status',
  });
  const values = [...filter.values];
  const scope = scopeFor(user, {
    workAlias: 'w',
    parameterIndex: values.length + 1,
  });
  values.push(...scope.values);
  const filterSql = filter.whereSql
    ? `AND ${filter.whereSql.slice('WHERE '.length)}`
    : '';
  const ctes = `
    WITH ranked_links AS (
      SELECT work_id, habitation_id, action,
             row_number() OVER (
               PARTITION BY work_id, habitation_id ORDER BY id DESC
             ) AS position
      FROM work_habitations
    ),
    active_links AS (
      SELECT links.work_id, links.habitation_id, h.gram_panchayat_id AS gp_id,
             gp.mandal_id
      FROM ranked_links links
      JOIN habitations h ON h.id = links.habitation_id
      LEFT JOIN gram_panchayats gp ON gp.id = h.gram_panchayat_id
      WHERE links.position = 1 AND links.action = 'LINK'
    ),
    ranked_officers AS (
      SELECT work_id, user_id, action,
             row_number() OVER (
               PARTITION BY work_id, user_id ORDER BY id DESC
             ) AS position
      FROM officer_assignments
    ),
    active_officers AS (
      SELECT work_id, user_id
      FROM ranked_officers
      WHERE position = 1 AND action = 'GRANT'
    ),
    eligible AS (
      SELECT DISTINCT w.id
      FROM works w
      LEFT JOIN active_links hl ON hl.work_id = w.id
      LEFT JOIN active_officers oa ON oa.work_id = w.id
      WHERE ${scope.sql}
      ${filterSql}
    )
  `;
  return { ctes, values, pagination };
}

async function inTransaction(callback) {
  const client = await pool.connect();
  let inTransaction = false;
  try {
    await client.query('BEGIN');
    inTransaction = true;
    const result = await callback(client);
    await client.query('COMMIT');
    inTransaction = false;
    return result;
  } catch (error) {
    if (inTransaction) {
      await client.query('ROLLBACK');
    }
    throw error;
  } finally {
    client.release();
  }
}

async function verifyWorkFile(client, fileId, workId, category = null) {
  const result = await client.query(
    `SELECT id
     FROM work_files
     WHERE id = $1 AND work_id = $2 AND ($3::text IS NULL OR category = $3)`,
    [fileId, workId, category],
  );
  if (!result.rowCount) {
    throw new HttpError(404, 'Work file not found');
  }
}

async function verifyActionOwner(client, workId, userId) {
  if (!userId) {
    return;
  }
  const result = await client.query(
    `SELECT u.id::text AS id, u.is_active, r.code AS role
     FROM users u JOIN roles r ON r.id = u.role_id
     WHERE u.id = $1`,
    [userId],
  );
  const owner = result.rows[0];
  if (!owner || !owner.is_active) {
    throw new HttpError(400, 'Action owner must be an active user');
  }
  if (owner.role === 'FIELD_OFFICER') {
    await assertWorkAccess(pool, { id: owner.id, role: owner.role }, workId, { write: true });
    return;
  }
  if (owner.role !== 'ADMIN') {
    await assertWorkAccess(pool, { id: owner.id, role: owner.role }, workId);
  }
}

async function loadWorkMoney(db, workId) {
  const result = await db.query(
    `SELECT b.id::text AS id, b.bill_reference AS "billReference",
            b.claim_amount::text AS gross, latest.state,
            latest.net_amount_passed::text AS "netAmountPassed",
            latest.certified_date AS "certifiedDate",
            b.payments_known AS "paymentsKnown",
            COALESCE((
              SELECT jsonb_agg(jsonb_build_object(
                'id', payment.id::text,
                'amount', payment.amount::text,
                'paidOn', payment.paid_on,
                'paymentReference', payment.payment_reference
              ) ORDER BY payment.id)
              FROM payments payment
              WHERE payment.bill_id = b.id
            ), '[]'::jsonb) AS payments,
            holding.desk
     FROM bills b
     LEFT JOIN LATERAL (
       SELECT state, net_amount_passed,
              CASE WHEN state = 'CERTIFIED' THEN created_at ELSE NULL END AS certified_date
       FROM bill_events
       WHERE bill_id = b.id
       ORDER BY id DESC LIMIT 1
     ) latest ON true
     LEFT JOIN LATERAL (
       SELECT desk FROM bill_holding_events
       WHERE bill_id = b.id
       ORDER BY id DESC LIMIT 1
     ) holding ON true
     WHERE b.work_id = $1
     ORDER BY b.id DESC`,
    [workId],
  );
  return summarizeMoney(result.rows);
}

function loadWorkOfficers(db, workId) {
  return db.query(
    `SELECT oa.id::text AS id, u.id::text AS "userId",
            u.full_name AS "fullName",
            CASE WHEN oa.role = 'FIELD_OFFICER' THEN 'EA' ELSE oa.role END AS role,
            oa.valid_from AS "validFrom", oa.valid_to AS "validTo",
            (oa.valid_from <= CURRENT_TIMESTAMP
             AND (oa.valid_to IS NULL OR oa.valid_to > CURRENT_TIMESTAMP)) AS "isActive"
     FROM officer_assignments oa
     JOIN users u ON u.id = oa.user_id
     JOIN roles r ON r.code = oa.role
     WHERE oa.work_id = $1
       AND oa.action = 'GRANT'
       AND oa.role IN ('EA', 'FIELD_OFFICER', 'AE_AEE', 'DEE', 'EE')
     ORDER BY oa.role, oa.valid_from, oa.id`,
    [workId],
  );
}

router.use(authenticate);

router.get('/', async (request, response, next) => {
  let filters;
  let limit;
  let offset;
  try {
    filters = parseSharedFilters(request.query);
    limit = request.query.limit === undefined ? 50 : Number(request.query.limit);
    offset = request.query.offset === undefined ? 0 : Number(request.query.offset);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new HttpError(400, 'limit must be an integer from 1 to 100');
    }
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new HttpError(400, 'offset must be a non-negative integer');
    }
  } catch (error) {
    next(error);
    return;
  }

  try {
    const { ctes, values } = buildWorkQuery(filters, request.user);
    const count = await pool.query(
      `${ctes} SELECT count(*)::text AS total FROM eligible`,
      values,
    );
    const pageValues = [...values, limit, offset];
    const rows = await pool.query(
      `${ctes}
       SELECT w.id::text AS id,
              w.work_number AS "workNumber",
              COALESCE(w.name, 'Not recorded') AS name,
              d.name AS department,
              wt.name AS "workType",
              g.name AS grant,
              w.work_year AS year,
              w.source_status AS "sourceStatus",
              CASE WHEN w.current_report_id IS NOT NULL
                   THEN w.current_status ELSE mapped.app_status END AS "mappedStatus",
              CASE WHEN w.current_report_id IS NOT NULL
                   THEN w.current_progress_percent::text
                   ELSE latest.progress_percent::text END AS "progressPercent",
              (handover.document_reference IS NOT NULL) AS "transferDocumentRecorded",
              w.sanctioned_amount::text AS "sanctionedAmount"
       FROM eligible e
       JOIN works w ON w.id = e.id
       LEFT JOIN departments d ON d.id = w.department_id
       LEFT JOIN work_types wt ON wt.id = w.work_type_id
       LEFT JOIN grants g ON g.id = w.grant_id
       LEFT JOIN LATERAL (
         SELECT progress_percent
         FROM (
           SELECT fr.progress_percent,
                  COALESCE(fr.device_time, fr.created_at) AS accepted_at
           FROM field_reports fr
           WHERE fr.work_id = w.id
             AND fr.status = 'accepted'
             AND fr.progress_percent IS NOT NULL
           UNION ALL
           SELECT update_row.progress_percent, update_row.created_at
           FROM work_updates update_row
           WHERE update_row.work_id = w.id
             AND update_row.progress_percent IS NOT NULL
             AND EXISTS (
               SELECT 1 FROM review_decisions decision
               WHERE decision.work_id = w.id
                 AND decision.submission_type = 'WORK_UPDATE'
                 AND decision.submission_id = update_row.id
                 AND decision.decision = 'APPROVED'
                 AND decision.id = (
                   SELECT max(latest_decision.id)
                   FROM review_decisions latest_decision
                   WHERE latest_decision.work_id = decision.work_id
                     AND latest_decision.submission_type = decision.submission_type
                     AND latest_decision.submission_id = decision.submission_id
                 )
             )
         ) accepted
         ORDER BY accepted_at DESC LIMIT 1
       ) latest ON true
       LEFT JOIN LATERAL (
         SELECT h.document_reference
         FROM handover_requests hr
         JOIN handovers h ON h.request_id = hr.id
         WHERE hr.work_id = w.id AND h.decision = 'APPROVED'
           AND NULLIF(btrim(h.document_reference), '') IS NOT NULL
         ORDER BY h.id DESC LIMIT 1
       ) handover ON true
       LEFT JOIN LATERAL (
         SELECT app_status
         FROM status_map
         WHERE source_pack IS NOT DISTINCT FROM w.source_pack
           AND source_text = w.source_status
           AND app_status IS NOT NULL
           AND is_test = false
         ORDER BY id DESC LIMIT 1
       ) mapped ON true
       ORDER BY w.id
       LIMIT $${pageValues.length - 1} OFFSET $${pageValues.length}`,
      pageValues,
    );
    const data = rows.rows.map((row) => {
      const currentStatus = appStatus({
        progressPercent: row.progressPercent,
        mappedStatus: row.mappedStatus,
        transferDocumentRecorded: row.transferDocumentRecorded,
      });
      return { ...row, status: row.sourceStatus, appStatus: currentStatus, displayStatus: currentStatus };
    });
    response.json({
      data,
      meta: {
        total: Number(count.rows[0].total),
        limit,
        offset,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.get('/:id/money', async (request, response, next) => {
  let workId;
  try {
    workId = positiveId(request.params.id, 'id');
    await assertWorkAccess(pool, request.user, workId, { allowAdmin: true });
  } catch (error) {
    next(error);
    return;
  }

  try {
    response.json({ data: await loadWorkMoney(pool, workId) });
  } catch (error) {
    next(error);
  }
});

router.get('/:id/officers', async (request, response, next) => {
  let workId;
  try {
    workId = positiveId(request.params.id, 'id');
    await assertWorkAccess(pool, request.user, workId);
  } catch (error) {
    next(error);
    return;
  }

  try {
    const result = await loadWorkOfficers(pool, workId);
    response.json({ data: result.rows });
  } catch (error) {
    next(error);
  }
});

router.get('/:id', async (request, response, next) => {
  let workId;
  try {
    workId = positiveId(request.params.id, 'id');
    await assertWorkAccess(pool, request.user, workId);
  } catch (error) {
    next(error);
    return;
  }

  try {
    const base = await pool.query(
      `SELECT w.id::text AS id, w.source_id AS "originalId",
              w.uuid_id::text AS "uuidId", w.work_number AS "workNumber",
              w.name,
              w.department_id::text AS "departmentId", d.name AS department,
              w.work_type_id::text AS "workTypeId", wt.name AS "workType",
              w.grant_id::text AS "grantId", g.name AS grant,
              w.agreement_id::text AS "agreementId",
              ag.agreement_number AS "agreementNumber",
              ag.agreement_amount::text AS "agreementAmount",
              ag.signed_on AS "agreementSignedOn",
              w.contractor_id::text AS "contractorId", c.name AS contractor,
              c.phone AS "contractorPhone",
              w.sanctioned_amount::text AS "sanctionedAmount",
              w.work_year AS year,
              w.original_target_date AS "originalTargetDate",
              w.source_status AS "sourceStatus",
              mapped.app_status AS "mappedStatus",
              w.current_stage AS "currentStage",
              w.current_status AS "currentStatus",
              w.current_report_id::text AS "currentReportId",
              handover.decision = 'APPROVED'
                AND handover.document_reference IS NOT NULL AS "transferDocumentRecorded",
              handover.document_reference AS "documentReference",
              handover.transferred_on AS "transferredOn",
              CASE WHEN w.current_report_id IS NOT NULL
                   THEN w.current_progress_percent::text
                   ELSE latest.progress_percent::text END AS "progressPercent",
              latest.field_status AS "fieldStatus",
              latest.doli_status AS "doliStatus",
              w.created_at AS "createdAt", w.updated_at AS "updatedAt"
       FROM works w
       LEFT JOIN departments d ON d.id = w.department_id
       LEFT JOIN work_types wt ON wt.id = w.work_type_id
       LEFT JOIN grants g ON g.id = w.grant_id
       LEFT JOIN agreements ag ON ag.id = w.agreement_id
       LEFT JOIN contractors c ON c.id = w.contractor_id
       LEFT JOIN LATERAL (
          SELECT progress_percent, field_status, doli_status
          FROM (
            SELECT fr.progress_percent, NULL::text AS field_status,
                   fr.work_status AS doli_status,
                   COALESCE(fr.device_time, fr.created_at) AS accepted_at
            FROM field_reports fr
            WHERE fr.work_id = w.id
              AND fr.status = 'accepted'
              AND fr.progress_percent IS NOT NULL
            UNION ALL
            SELECT update_row.progress_percent, update_row.field_status,
                   update_row.doli_status, update_row.created_at AS accepted_at
            FROM work_updates update_row
            WHERE update_row.work_id = w.id
              AND update_row.progress_percent IS NOT NULL
              AND EXISTS (
                SELECT 1 FROM review_decisions decision
                WHERE decision.work_id = w.id
                  AND decision.submission_type = 'WORK_UPDATE'
                  AND decision.submission_id = update_row.id
                  AND decision.decision = 'APPROVED'
                  AND decision.id = (
                    SELECT max(latest_decision.id)
                    FROM review_decisions latest_decision
                    WHERE latest_decision.work_id = decision.work_id
                      AND latest_decision.submission_type = decision.submission_type
                      AND latest_decision.submission_id = decision.submission_id
                  )
              )
          ) accepted
          ORDER BY accepted_at DESC LIMIT 1
       ) latest ON true
       LEFT JOIN LATERAL (
          SELECT h.decision, h.document_reference, h.transferred_on
         FROM handover_requests hr
         JOIN handovers h ON h.request_id = hr.id
          WHERE hr.work_id = w.id
            AND h.decision = 'APPROVED'
            AND NULLIF(btrim(h.document_reference), '') IS NOT NULL
         ORDER BY h.id DESC LIMIT 1
       ) handover ON true
       LEFT JOIN LATERAL (
          SELECT app_status
          FROM status_map
          WHERE source_pack IS NOT DISTINCT FROM w.source_pack
            AND source_text = w.source_status
            AND app_status IS NOT NULL
            AND is_test = false
          ORDER BY id DESC LIMIT 1
       ) mapped ON true
       WHERE w.id = $1`,
      [workId],
    );
    const currentWork = base.rows[0];
    if (currentWork.currentReportId) {
      currentWork.mappedStatus = currentWork.currentStatus;
    }
    currentWork.appStatus = appStatus({
       progressPercent: currentWork.progressPercent,
       mappedStatus: currentWork.mappedStatus,
       transferDocumentRecorded: currentWork.transferDocumentRecorded,
    });
    currentWork.displayStatus = currentWork.appStatus;

    const [
      habitations,
      officers,
      updates,
      reports,
       fieldReports,
      bills,
      extensions,
      handovers,
      files,
      photos,
      aiComparisons,
      decisions,
      issues,
      actions,
      damages,
    ] = await Promise.all([
      pool.query(
        `WITH ranked AS (
           SELECT habitation_id, action,
                  row_number() OVER (
                    PARTITION BY work_id, habitation_id ORDER BY id DESC
                  ) AS position
           FROM work_habitations WHERE work_id = $1
         )
         SELECT h.id::text AS "habitationId", h.name AS village,
                gp.id::text AS "gpId", gp.name AS "gpName",
                gp.mandal_id::text AS "mandalId", m.name AS "mandalName"
         FROM ranked r
         JOIN habitations h ON h.id = r.habitation_id
         LEFT JOIN gram_panchayats gp ON gp.id = h.gram_panchayat_id
         LEFT JOIN mandals m ON m.id = gp.mandal_id
         WHERE r.position = 1 AND r.action = 'LINK'
         ORDER BY h.id`,
        [workId],
      ),
      loadWorkOfficers(pool, workId),
      pool.query(
        `SELECT id::text AS id, progress_percent::text AS "progressPercent",
                field_status AS "fieldStatus", doli_status AS "doliStatus",
                notes, submitted_by::text AS "submittedBy", created_at AS "createdAt"
         FROM work_updates WHERE work_id = $1 ORDER BY id DESC`,
        [workId],
      ),
      pool.query(
        `SELECT id::text AS id, period_start AS "periodStart",
                period_end AS "periodEnd", report_text AS "reportText",
                work_file_id::text AS "workFileId",
                submitted_by::text AS "submittedBy", created_at AS "createdAt"
         FROM weekly_reports WHERE work_id = $1 ORDER BY id DESC`,
        [workId],
      ),
      pool.query(
        `SELECT id::text AS id, report_uuid::text AS "reportUuid",
                status, device_time AS "deviceTime", server_time AS "serverTime",
                stage, quantities, progress_percent::text AS "progressPercent",
                expenditure::text AS expenditure, work_done AS "workDone",
                bottleneck, next_action AS "nextAction",
                no_change_reason AS "noChangeReason", work_status AS "workStatus",
                halted_reason AS "haltedReason",
                action_owner_id::text AS "actionOwnerId", created_at AS "createdAt"
         FROM field_reports
         WHERE work_id = $1
         ORDER BY created_at DESC, id DESC`,
        [workId],
      ),
      loadWorkMoney(pool, workId),
      pool.query(
        `SELECT e.id::text AS id, e.requested_target_date AS "requestedTargetDate",
                e.reason, e.requested_by::text AS "requestedBy",
                e.created_at AS "requestedAt",
                d.decision, d.approved_target_date AS "approvedTargetDate",
                d.decided_by::text AS "decidedBy", d.created_at AS "decidedAt"
         FROM extensions e
         LEFT JOIN LATERAL (
           SELECT decision, approved_target_date, decided_by, created_at
           FROM extension_decisions
           WHERE extension_id = e.id ORDER BY id DESC LIMIT 1
         ) d ON true
         WHERE e.work_id = $1 ORDER BY e.id DESC`,
        [workId],
      ),
      pool.query(
        `SELECT hr.id::text AS "requestId", hr.notes,
                hr.requested_by::text AS "requestedBy",
                hr.created_at AS "requestedAt",
                h.decision, h.document_reference AS "documentReference",
                h.transferred_on AS "transferredOn",
                h.proof_file_id::text AS "proofFileId",
                h.decided_by::text AS "decidedBy", h.created_at AS "decidedAt"
         FROM handover_requests hr
         LEFT JOIN LATERAL (
           SELECT decision, document_reference, transferred_on,
                  proof_file_id, decided_by, created_at
           FROM handovers WHERE request_id = hr.id ORDER BY id DESC LIMIT 1
         ) h ON true
         WHERE hr.work_id = $1 ORDER BY hr.id DESC`,
        [workId],
      ),
      pool.query(
        `SELECT id::text AS id, original_filename AS "originalFilename",
                media_type AS "mediaType", size_bytes::text AS "sizeBytes",
                category, uploaded_by::text AS "uploadedBy", created_at AS "createdAt",
                '/api/v1/works/${workId}/files/' || id::text AS "downloadPath"
         FROM work_files WHERE work_id = $1 ORDER BY id DESC`,
        [workId],
      ),
      pool.query(
        `SELECT p.id::text AS id, p.work_file_id::text AS "workFileId",
                p.captured_at AS "capturedAt", p.uploaded_by::text AS "uploadedBy",
                p.created_at AS "createdAt"
         FROM photos p WHERE p.work_id = $1 ORDER BY p.id DESC`,
        [workId],
      ),
      pool.query(
        `SELECT id::text AS id, input_file_ids AS "inputFileIds",
                result, status, created_at AS "createdAt"
         FROM ai_comparisons WHERE work_id = $1 ORDER BY id DESC`,
        [workId],
      ),
      pool.query(
        `SELECT id::text AS id, submission_type AS "submissionType",
                submission_id::text AS "submissionId", decision, comment,
                decided_by::text AS "decidedBy", created_at AS "decidedAt"
         FROM review_decisions WHERE work_id = $1 ORDER BY id DESC`,
        [workId],
      ),
      pool.query(
        `SELECT id::text AS id, title, description,
                description AS bottleneck,
                owner_user_id::text AS "ownerUserId", due_date AS "dueDate",
                owner_user_id::text AS "actionOwnerId",
                created_by::text AS "createdBy", created_at AS "createdAt",
                COALESCE((
                  SELECT jsonb_agg(jsonb_build_object(
                    'id', closure.id::text,
                    'closureProofFileId', closure.closure_proof_file_id::text,
                    'reason', closure.reason,
                    'closedBy', closure.closed_by::text,
                    'closedAt', closure.created_at
                  ) ORDER BY closure.id)
                  FROM issue_closures closure
                  WHERE closure.issue_id = issues.id
                ), '[]'::jsonb) AS closures
         FROM issues WHERE work_id = $1 ORDER BY id DESC`,
        [workId],
      ),
      pool.query(
        `SELECT a.id::text AS id, a.issue_id::text AS "issueId",
                a.description, a.owner_user_id::text AS "ownerUserId",
                a.due_date AS "dueDate", a.created_by::text AS "createdBy",
                a.created_at AS "createdAt",
                closure.proof_file_id::text AS "closureProofFileId",
                closure.closed_by::text AS "closedBy",
                closure.created_at AS "closedAt"
         FROM actions a
         JOIN issues i ON i.id = a.issue_id
         LEFT JOIN LATERAL (
           SELECT proof_file_id, closed_by, created_at
           FROM action_closures WHERE action_id = a.id ORDER BY id DESC LIMIT 1
         ) closure ON true
         WHERE i.work_id = $1 ORDER BY a.id DESC`,
        [workId],
      ),
      pool.query(
        `SELECT d.id::text AS id, d.stretch, d.passability,
                d.owner_user_id::text AS "ownerUserId", d.deadline,
                d.damage_cost::text AS "damageCost",
                d.reported_by::text AS "reportedBy", d.created_at AS "createdAt",
                COALESCE(
                  (SELECT jsonb_agg(jsonb_build_object(
                    'id', repair.id::text,
                    'description', repair.description,
                    'proofFileId', repair.proof_file_id::text,
                    'submittedBy', repair.submitted_by::text,
                    'createdAt', repair.created_at
                  ) ORDER BY repair.id DESC)
                   FROM damage_repair_submissions repair
                   WHERE repair.damage_record_id = d.id),
                  '[]'::jsonb
                ) AS repairs
         FROM damage_records d WHERE d.work_id = $1 ORDER BY d.id DESC`,
        [workId],
      ),
    ]);

    const lastAcceptedReport = fieldReports.rows
      .filter((report) => report.status === 'accepted')
      .sort((left, right) => (
        new Date(right.deviceTime).getTime() - new Date(left.deviceTime).getTime()
      ))[0] || null;
    const pendingReport = fieldReports.rows.find(
      (report) => report.status !== 'accepted',
    ) || null;
    const extractedReport = fieldReports.rows[0] || {};
    const extractedValues = Object.fromEntries([
      ['stage', extractedReport.stage ?? null],
      ['quantities', extractedReport.quantities ?? null],
      ['progressPercent', extractedReport.progressPercent ?? null],
      ['expenditure', extractedReport.expenditure ?? null],
      ['workDone', extractedReport.workDone ?? null],
      ['bottleneck', extractedReport.bottleneck ?? null],
      ['nextAction', extractedReport.nextAction ?? null],
      ['workStatus', extractedReport.workStatus ?? null],
    ].map(([field, value]) => [field, { value, verified: false }]));
    const openIssues = issues.rows.filter((issue) => issue.closures.length === 0);
    const waitingBills = bills.bills.filter(
      (bill) => bill.desk && (bill.pending === null || bill.pending !== '0.00'),
    );
    const approvedExtensions = extensions.rows.filter(
      (extension) => extension.decision === 'APPROVED',
    );
    const briefWork = {
      ...currentWork,
      pendingReport,
      officers: officers.rows.some((officer) => officer.isActive)
        ? officers.rows.filter((officer) => officer.isActive).map((officer) => officer.role)
        : null,
    };
    response.json({
      data: {
        ...currentWork,
        location: habitations.rows,
        villages: habitations.rows,
        officers: officers.rows,
        updates: updates.rows,
        weeklyReports: reports.rows,
        lastAcceptedReport,
        pendingReport,
        originalFieldNotes: [
          ...fieldReports.rows.map((report) => ({
            id: report.id,
            source: 'field_report',
            status: report.status,
            deviceTime: report.deviceTime,
            workDone: report.workDone,
            bottleneck: report.bottleneck,
            nextAction: report.nextAction,
            noChangeReason: report.noChangeReason,
          })),
          ...updates.rows.filter((update) => update.notes).map((update) => ({
            id: update.id,
            source: 'work_update',
            notes: update.notes,
            createdAt: update.createdAt,
          })),
        ],
        extractedValues,
        bills: bills.bills,
        financialSummary: {
          pendingCertifiedPayment: bills.totalPending,
          uncertifiedClaims: bills.uncertifiedClaims,
        },
        extensions: extensions.rows,
        approvedExtensions,
        handovers: handovers.rows,
        files: files.rows,
        photos: photos.rows,
        aiComparisons: aiComparisons.rows,
        reviewDecisions: decisions.rows,
        issues: issues.rows,
        openIssues,
        actions: actions.rows,
        damageRecords: damages.rows,
        brief: buildBrief({
          work: briefWork,
          lastAcceptedReport,
          openIssues: openIssues.length,
          waitingBills: waitingBills.length,
        }),
      },
    });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id', requireRole('ADMIN'), async (request, response, next) => {
  let workId;
  let reason;
  let requested;
  try {
    workId = positiveId(request.params.id, 'id');
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new HttpError(400, 'A JSON object is required');
    }
    reason = requiredText(body.reason, 'reason');
    const mapping = {
      name: { column: 'name', value: (value) => optionalText(value, 'name', 500) },
      departmentId: { column: 'department_id', value: (value) => optionalUserId(value, 'departmentId') },
      workTypeId: { column: 'work_type_id', value: (value) => optionalUserId(value, 'workTypeId') },
      grantId: { column: 'grant_id', value: (value) => optionalUserId(value, 'grantId') },
      agreementId: { column: 'agreement_id', value: (value) => optionalUserId(value, 'agreementId') },
      contractorId: { column: 'contractor_id', value: (value) => optionalUserId(value, 'contractorId') },
      sanctionedAmount: { column: 'sanctioned_amount', value: (value) => money(value, 'sanctionedAmount') },
      originalTargetDate: { column: 'original_target_date', value: (value) => optionalDate(value, 'originalTargetDate') },
      sourceStatus: { column: 'source_status', value: (value) => optionalText(value, 'sourceStatus', 200) },
      workYear: {
        column: 'work_year',
        value: (value) => {
          if (value === undefined || value === null) {
            return null;
          }
          if (!Number.isInteger(value) || !Number.isSafeInteger(value)) {
            throw new HttpError(400, 'workYear must be an integer or null');
          }
          return value;
        },
      },
    };
    const unknownFields = Object.keys(body).filter(
      (field) => field !== 'reason' && !Object.hasOwn(mapping, field),
    );
    if (unknownFields.length) {
      throw new HttpError(400, `Unsupported work fields: ${unknownFields.join(', ')}`);
    }
    requested = Object.fromEntries(
      Object.entries(mapping)
        .filter(([field]) => Object.hasOwn(body, field))
        .map(([field, item]) => [field, item.value(body[field])]),
    );
    if (!Object.keys(requested).length) {
      throw new HttpError(400, 'Provide at least one work field to correct');
    }
    await assertWorkAccess(pool, request.user, workId);
  } catch (error) {
    next(error);
    return;
  }

  try {
    const updated = await inTransaction(async (client) => {
      const beforeResult = await client.query(
        `SELECT name, department_id::text AS "departmentId",
                work_type_id::text AS "workTypeId",
                grant_id::text AS "grantId", agreement_id::text AS "agreementId",
                contractor_id::text AS "contractorId",
                sanctioned_amount::text AS "sanctionedAmount",
                original_target_date AS "originalTargetDate",
                source_status AS "sourceStatus", work_year AS "workYear"
         FROM works WHERE id = $1 FOR UPDATE`,
        [workId],
      );
      if (!beforeResult.rowCount) {
        throw new HttpError(404, 'Work not found');
      }
      const before = beforeResult.rows[0];
      const changed = Object.entries(requested).filter(([field, value]) => (
        String(before[field] ?? '') !== String(value ?? '')
      ));
      if (!changed.length) {
        throw new HttpError(400, 'The supplied values do not change the work record');
      }
      const mapping = {
        name: 'name',
        departmentId: 'department_id',
        workTypeId: 'work_type_id',
        grantId: 'grant_id',
        agreementId: 'agreement_id',
        contractorId: 'contractor_id',
        sanctionedAmount: 'sanctioned_amount',
        originalTargetDate: 'original_target_date',
        sourceStatus: 'source_status',
        workYear: 'work_year',
      };
      const values = [workId];
      const assignments = changed.map(([field, value]) => {
        values.push(value);
        return `${mapping[field]} = $${values.length}`;
      });
      const newValues = Object.fromEntries(changed);
      const oldValues = Object.fromEntries(
        changed.map(([field]) => [field, before[field]]),
      );
      const result = await client.query(
        `UPDATE works
         SET ${assignments.join(', ')}, updated_at = now()
         WHERE id = $1
         RETURNING id::text AS id, updated_at AS "updatedAt"`,
        values,
      );
      for (const [field, value] of changed) {
        await writeCorrection(client, {
          entityType: 'work',
          entityId: workId,
          fieldName: field,
          oldValue: before[field],
          newValue: value,
          reason,
          correctedBy: request.user.id,
        });
      }
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'work',
        entityId: workId,
        action: 'WORK_CORRECTED',
        oldValues,
        newValues: { ...newValues, reason },
      });
      return result.rows[0];
    });
    response.json({ data: updated });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/updates', requireRole('FIELD_OFFICER'), async (request, response, next) => {
  let workId;
  let values;
  try {
    workId = positiveId(request.params.id, 'id');
    const body = request.body || {};
    values = {
      progressPercent: progress(body.progressPercent),
      fieldStatus: optionalText(body.fieldStatus, 'fieldStatus', 200),
      doliStatus: optionalText(body.doliStatus, 'doliStatus', 200),
      notes: optionalText(body.notes, 'notes'),
    };
    if (Object.values(values).every((value) => value === null)) {
      throw new HttpError(400, 'At least one update field is required');
    }
    await assertWorkAccess(pool, request.user, workId, { write: true });
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const result = await client.query(
        `INSERT INTO work_updates
           (work_id, progress_percent, field_status, doli_status, notes, submitted_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [
          workId,
          values.progressPercent,
          values.fieldStatus,
          values.doliStatus,
          values.notes,
          request.user.id,
        ],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'work_update',
        entityId: result.rows[0].id,
        action: 'WORK_UPDATE_SUBMITTED',
        newValues: { workId, ...values },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/weekly-reports', requireRole('FIELD_OFFICER'), async (request, response, next) => {
  let workId;
  let report;
  try {
    workId = positiveId(request.params.id, 'id');
    const body = request.body || {};
    report = {
      periodStart: optionalDate(body.periodStart, 'periodStart'),
      periodEnd: optionalDate(body.periodEnd, 'periodEnd'),
      reportText: requiredText(body.reportText, 'reportText'),
      fileId: optionalUserId(body.workFileId, 'workFileId'),
    };
    if (
      report.periodStart
      && report.periodEnd
      && report.periodEnd < report.periodStart
    ) {
      throw new HttpError(400, 'periodEnd must not be before periodStart');
    }
    await assertWorkAccess(pool, request.user, workId, { write: true });
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      if (report.fileId) {
        await verifyWorkFile(client, report.fileId, workId, 'REPORT');
      }
      const result = await client.query(
        `INSERT INTO weekly_reports
           (work_id, period_start, period_end, report_text, submitted_by, work_file_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [
          workId,
          report.periodStart,
          report.periodEnd,
          report.reportText,
          request.user.id,
          report.fileId,
        ],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'weekly_report',
        entityId: result.rows[0].id,
        action: 'WEEKLY_REPORT_SUBMITTED',
        newValues: { workId, ...report },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/damage-records', requireRole('FIELD_OFFICER'), async (request, response, next) => {
  let workId;
  let damage;
  try {
    workId = positiveId(request.params.id, 'id');
    const body = request.body || {};
    damage = {
      stretch: optionalText(body.stretch, 'stretch', 1000),
      passability: optionalText(body.passability, 'passability', 200),
      deadline: optionalDate(body.deadline, 'deadline'),
      damageCost: money(body.damageCost, 'damageCost'),
    };
    if (Object.values(damage).every((value) => value === null)) {
      throw new HttpError(400, 'At least one damage detail is required');
    }
    await assertWorkAccess(pool, request.user, workId, { write: true });
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const result = await client.query(
        `INSERT INTO damage_records
           (work_id, stretch, passability, owner_user_id, deadline, damage_cost, reported_by)
         VALUES ($1, $2, $3, $4, $5, $6, $4)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [
          workId,
          damage.stretch,
          damage.passability,
          request.user.id,
          damage.deadline,
          damage.damageCost,
        ],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'damage_record',
        entityId: result.rows[0].id,
        action: 'DAMAGE_REPORTED',
        newValues: { workId, ...damage },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:workId/damage-records/:damageId/repairs', requireRole('FIELD_OFFICER'), async (request, response, next) => {
  let workId;
  let damageId;
  let description;
  let proofFileId;
  try {
    workId = positiveId(request.params.workId, 'workId');
    damageId = positiveId(request.params.damageId, 'damageId');
    description = requiredText(request.body && request.body.description, 'description');
    proofFileId = optionalUserId(request.body && request.body.proofFileId, 'proofFileId');
    await assertWorkAccess(pool, request.user, workId, { write: true });
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const damage = await client.query(
        'SELECT id FROM damage_records WHERE id = $1 AND work_id = $2',
        [damageId, workId],
      );
      if (!damage.rowCount) {
        throw new HttpError(404, 'Damage record not found');
      }
      if (proofFileId) {
        await verifyWorkFile(client, proofFileId, workId, 'CLOSURE_PROOF');
      }
      const result = await client.query(
        `INSERT INTO damage_repair_submissions
           (damage_record_id, description, proof_file_id, submitted_by)
         VALUES ($1, $2, $3, $4)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [damageId, description, proofFileId, request.user.id],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'damage_repair',
        entityId: result.rows[0].id,
        action: 'DAMAGE_REPAIR_SUBMITTED',
        newValues: { workId, damageId, description, proofFileId },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/bills', requireRole('FIELD_OFFICER'), async (request, response, next) => {
  let workId;
  let claimAmount;
  let billReference;
  try {
    workId = positiveId(request.params.id, 'id');
    claimAmount = money(request.body && request.body.claimAmount, 'claimAmount', { required: true });
    billReference = optionalText(request.body && request.body.billReference, 'billReference', 200);
    await assertWorkAccess(pool, request.user, workId, { write: true });
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const bill = await client.query(
        `INSERT INTO bills (work_id, claim_amount, bill_reference, created_by)
         VALUES ($1, $2, $3, $4)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [workId, claimAmount, billReference, request.user.id],
      );
      await client.query(
        `INSERT INTO bill_events (bill_id, state, created_by)
         VALUES ($1, 'SUBMITTED', $2)`,
        [bill.rows[0].id, request.user.id],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'bill',
        entityId: bill.rows[0].id,
        action: 'BILL_SUBMITTED',
        newValues: { workId, claimAmount, billReference },
      });
      return bill.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:workId/bills/:billId/certification', requireRole('APPROVER'), async (request, response, next) => {
  let workId;
  let billId;
  let netAmountPassed;
  let comment;
  try {
    workId = positiveId(request.params.workId, 'workId');
    billId = positiveId(request.params.billId, 'billId');
    netAmountPassed = money(
      request.body && request.body.netAmountPassed,
      'netAmountPassed',
      { required: true },
    );
    comment = optionalText(request.body && request.body.comment, 'comment');
    await assertWorkAccess(pool, request.user, workId);
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const bill = await client.query(
        `SELECT b.claim_amount::text AS claim_amount, b.created_by::text AS created_by,
                latest.state
         FROM bills b
         LEFT JOIN LATERAL (
           SELECT state FROM bill_events WHERE bill_id = b.id
           ORDER BY id DESC LIMIT 1
         ) latest ON true
         WHERE b.id = $1 AND b.work_id = $2
         FOR UPDATE OF b`,
        [billId, workId],
      );
      if (!bill.rowCount) {
        throw new HttpError(404, 'Bill not found');
      }
      if (bill.rows[0].created_by === request.user.id) {
        throw new HttpError(403, 'A reviewer cannot certify their own bill');
      }
      if (bill.rows[0].state === 'CERTIFIED') {
        throw new HttpError(409, 'Bill is already certified');
      }
      const amountCheck = await client.query(
        'SELECT $1::numeric <= $2::numeric AS within_claim',
        [netAmountPassed, bill.rows[0].claim_amount],
      );
      if (!amountCheck.rows[0].within_claim) {
        throw new HttpError(400, 'netAmountPassed cannot exceed the submitted claim');
      }
      const result = await client.query(
        `INSERT INTO bill_events
           (bill_id, state, net_amount_passed, comment, created_by)
         VALUES ($1, 'CERTIFIED', $2, $3, $4)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [billId, netAmountPassed, comment, request.user.id],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'bill',
        entityId: billId,
        action: 'BILL_CERTIFIED',
        newValues: { workId, netAmountPassed, comment },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:workId/bills/:billId/payments', requireRole('ADMIN'), async (request, response, next) => {
  let workId;
  let billId;
  let amount;
  let paidOn;
  let paymentReference;
  try {
    workId = positiveId(request.params.workId, 'workId');
    billId = positiveId(request.params.billId, 'billId');
    amount = money(request.body && request.body.amount, 'amount', { required: true });
    paidOn = optionalDate(request.body && request.body.paidOn, 'paidOn');
    paymentReference = optionalText(
      request.body && request.body.paymentReference,
      'paymentReference',
      200,
    );
    await assertWorkAccess(pool, request.user, workId, { allowAdmin: true });
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const bill = await client.query(
        `SELECT latest.state, latest.net_amount_passed::text AS net_amount_passed
         FROM bills b
         LEFT JOIN LATERAL (
           SELECT state, net_amount_passed
           FROM bill_events WHERE bill_id = b.id ORDER BY id DESC LIMIT 1
         ) latest ON true
         WHERE b.id = $1 AND b.work_id = $2
         FOR UPDATE OF b`,
        [billId, workId],
      );
      if (!bill.rowCount) {
        throw new HttpError(404, 'Bill not found');
      }
      if (bill.rows[0].state !== 'CERTIFIED') {
        throw new HttpError(409, 'Payments can only be recorded against a certified bill');
      }
      const total = await client.query(
        `SELECT COALESCE(sum(amount), 0)::text AS paid
         FROM payments WHERE bill_id = $1`,
        [billId],
      );
      const balance = decimalCents(bill.rows[0].net_amount_passed)
        - decimalCents(total.rows[0].paid);
      if (decimalCents(amount) > balance) {
        throw new HttpError(400, 'Payment cannot exceed the certified unpaid amount');
      }
      const result = await client.query(
        `INSERT INTO payments
           (bill_id, amount, paid_on, payment_reference, recorded_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [billId, amount, paidOn, paymentReference, request.user.id],
      );
      await client.query(
        'UPDATE bills SET payments_known = true WHERE id = $1',
        [billId],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'payment',
        entityId: result.rows[0].id,
        action: 'PAYMENT_RECORDED',
        newValues: { workId, billId, amount, paidOn, paymentReference },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:workId/bills/:billId/payments-known', requireRole('ADMIN'), async (request, response, next) => {
  let workId;
  let billId;
  try {
    workId = positiveId(request.params.workId, 'workId');
    billId = positiveId(request.params.billId, 'billId');
    if (!request.body || request.body.paymentsKnown !== true) {
      throw new HttpError(400, 'paymentsKnown must be true');
    }
    await assertWorkAccess(pool, request.user, workId, { allowAdmin: true });
  } catch (error) {
    next(error);
    return;
  }

  try {
    const updated = await inTransaction(async (client) => {
      const bill = await client.query(
        `UPDATE bills
         SET payments_known = true
         WHERE id = $1 AND work_id = $2
         RETURNING id::text AS "billId"`,
        [billId, workId],
      );
      if (!bill.rowCount) {
        throw new HttpError(404, 'Bill not found');
      }
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'bill',
        entityId: billId,
        action: 'BILL_PAYMENTS_CONFIRMED',
        newValues: { workId, paymentsKnown: true },
      });
      return { ...bill.rows[0], paymentsKnown: true };
    });
    response.status(201).json({ data: updated });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/extensions', requireRole('FIELD_OFFICER'), async (request, response, next) => {
  let workId;
  let requestedTargetDate;
  let reason;
  try {
    workId = positiveId(request.params.id, 'id');
    requestedTargetDate = optionalDate(
      request.body && request.body.requestedTargetDate,
      'requestedTargetDate',
      true,
    );
    reason = requiredText(request.body && request.body.reason, 'reason');
    await assertWorkAccess(pool, request.user, workId, { write: true });
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const result = await client.query(
        `INSERT INTO extensions (work_id, requested_target_date, reason, requested_by)
         VALUES ($1, $2, $3, $4)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [workId, requestedTargetDate, reason, request.user.id],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'extension',
        entityId: result.rows[0].id,
        action: 'EXTENSION_REQUESTED',
        newValues: { workId, requestedTargetDate, reason },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:workId/extensions/:extensionId/decision', requireRole('APPROVER'), async (request, response, next) => {
  let workId;
  let extensionId;
  let decision;
  let approvedTargetDate;
  try {
    workId = positiveId(request.params.workId, 'workId');
    extensionId = positiveId(request.params.extensionId, 'extensionId');
    decision = request.body && request.body.decision;
    if (!['APPROVED', 'REJECTED'].includes(decision)) {
      throw new HttpError(400, 'decision must be APPROVED or REJECTED');
    }
    approvedTargetDate = optionalDate(
      request.body && request.body.approvedTargetDate,
      'approvedTargetDate',
      decision === 'APPROVED',
    );
    if (decision === 'REJECTED' && approvedTargetDate) {
      throw new HttpError(400, 'approvedTargetDate is only valid for an approval');
    }
    await assertWorkAccess(pool, request.user, workId);
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const extension = await client.query(
        `SELECT requested_by::text AS requested_by
         FROM extensions WHERE id = $1 AND work_id = $2 FOR UPDATE`,
        [extensionId, workId],
      );
      if (!extension.rowCount) {
        throw new HttpError(404, 'Extension request not found');
      }
      if (extension.rows[0].requested_by === request.user.id) {
        throw new HttpError(403, 'A reviewer cannot decide their own extension request');
      }
      const result = await client.query(
        `INSERT INTO extension_decisions
           (extension_id, decision, approved_target_date, decided_by)
         VALUES ($1, $2, $3, $4)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [extensionId, decision, approvedTargetDate, request.user.id],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'extension',
        entityId: extensionId,
        action: 'EXTENSION_DECIDED',
        newValues: { workId, decision, approvedTargetDate },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/handover', requireRole('AE_AEE', 'DEE', 'EE'), async (request, response, next) => {
  let workId;
  let documentReference;
  let transferredOn;
  try {
    workId = positiveId(request.params.id, 'id');
    documentReference = requiredText(
      request.body && request.body.documentReference,
      'documentReference',
      200,
    );
    transferredOn = optionalDate(
      request.body && request.body.transferredOn,
      'transferredOn',
      true,
    );
    await assertWorkAccess(pool, request.user, workId);
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const progressResult = await client.query(
        `SELECT CASE WHEN w.current_report_id IS NOT NULL
                     THEN w.current_progress_percent
                     ELSE accepted.progress_percent END AS progress_percent
         FROM works w
         LEFT JOIN LATERAL (
           SELECT progress_percent
           FROM (
             SELECT fr.progress_percent,
                    COALESCE(fr.device_time, fr.created_at) AS accepted_at
           FROM field_reports fr
           WHERE fr.work_id = $1
             AND fr.status = 'accepted'
             AND fr.progress_percent IS NOT NULL
           UNION ALL
             SELECT update_row.progress_percent, update_row.created_at AS accepted_at
           FROM work_updates update_row
           WHERE update_row.work_id = $1
             AND update_row.progress_percent IS NOT NULL
             AND EXISTS (
               SELECT 1 FROM review_decisions decision
               WHERE decision.work_id = $1
                 AND decision.submission_type = 'WORK_UPDATE'
                 AND decision.submission_id = update_row.id
                 AND decision.decision = 'APPROVED'
                 AND decision.id = (
                   SELECT max(latest_decision.id)
                   FROM review_decisions latest_decision
                   WHERE latest_decision.work_id = decision.work_id
                     AND latest_decision.submission_type = decision.submission_type
                     AND latest_decision.submission_id = decision.submission_id
                 )
             )
           ) accepted
           ORDER BY accepted_at DESC
           LIMIT 1
         ) accepted ON true
         WHERE w.id = $1`,
        [workId],
      );
      if (
        !progressResult.rowCount
        || Number(progressResult.rows[0].progress_percent) !== 100
      ) {
        throw new HttpError(409, 'Handover requires an accepted 100% progress report');
      }
      const requestRow = await client.query(
        `INSERT INTO handover_requests (work_id, requested_by)
         VALUES ($1, $2)
         RETURNING id::text AS id`,
        [workId, request.user.id],
      );
      const result = await client.query(
        `INSERT INTO handovers
           (request_id, decision, document_reference, transferred_on, decided_by)
         VALUES ($1, 'APPROVED', $2, $3, $4)
         RETURNING id::text AS id, document_reference AS "documentReference",
                   transferred_on AS "transferredOn", created_at AS "createdAt"`,
        [requestRow.rows[0].id, documentReference, transferredOn, request.user.id],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'handover',
        entityId: result.rows[0].id,
        action: 'WORK_HANDED_OVER',
        newValues: { workId, documentReference, transferredOn },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/handovers', requireRole('FIELD_OFFICER'), async (request, response, next) => {
  let workId;
  let notes;
  try {
    workId = positiveId(request.params.id, 'id');
    notes = optionalText(request.body && request.body.notes, 'notes');
    await assertWorkAccess(pool, request.user, workId, { write: true });
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const progressResult = await client.query(
        `SELECT progress_percent
         FROM work_updates WHERE work_id = $1
         ORDER BY id DESC LIMIT 1`,
        [workId],
      );
      if (
        !progressResult.rowCount
        || Number(progressResult.rows[0].progress_percent) !== 100
      ) {
        throw new HttpError(409, 'Handover can be requested only after 100% completion is recorded');
      }
      const result = await client.query(
        `INSERT INTO handover_requests (work_id, notes, requested_by)
         VALUES ($1, $2, $3)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [workId, notes, request.user.id],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'handover_request',
        entityId: result.rows[0].id,
        action: 'HANDOVER_REQUESTED',
        newValues: { workId, notes },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:workId/handovers/:requestId/decision', requireRole('APPROVER'), async (request, response, next) => {
  let workId;
  let requestId;
  let decision;
  let transferredOn;
  let proofFileId;
  try {
    workId = positiveId(request.params.workId, 'workId');
    requestId = positiveId(request.params.requestId, 'requestId');
    decision = request.body && request.body.decision;
    if (!['APPROVED', 'REJECTED'].includes(decision)) {
      throw new HttpError(400, 'decision must be APPROVED or REJECTED');
    }
    if (decision === 'APPROVED') {
      throw new HttpError(409, 'Only POST /works/:id/handover can record a transfer');
    }
    transferredOn = optionalDate(
      request.body && request.body.transferredOn,
      'transferredOn',
      decision === 'APPROVED',
    );
    proofFileId = optionalUserId(request.body && request.body.proofFileId, 'proofFileId');
    if (decision === 'APPROVED' && !proofFileId) {
      throw new HttpError(400, 'proofFileId is required for an approved handover');
    }
    if (decision === 'REJECTED' && (transferredOn || proofFileId)) {
      throw new HttpError(400, 'Transfer date and proof are only valid for approval');
    }
    await assertWorkAccess(pool, request.user, workId);
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const handoverRequest = await client.query(
        `SELECT requested_by::text AS requested_by
         FROM handover_requests WHERE id = $1 AND work_id = $2 FOR UPDATE`,
        [requestId, workId],
      );
      if (!handoverRequest.rowCount) {
        throw new HttpError(404, 'Handover request not found');
      }
      if (handoverRequest.rows[0].requested_by === request.user.id) {
        throw new HttpError(403, 'A reviewer cannot decide their own handover request');
      }
      if (proofFileId) {
        await verifyWorkFile(client, proofFileId, workId, 'CLOSURE_PROOF');
      }
      const result = await client.query(
        `INSERT INTO handovers
           (request_id, decision, transferred_on, proof_file_id, decided_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [requestId, decision, transferredOn, proofFileId, request.user.id],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'handover',
        entityId: result.rows[0].id,
        action: 'HANDOVER_DECIDED',
        newValues: { workId, requestId, decision, transferredOn, proofFileId },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:workId/reviews', requireRole('APPROVER'), async (request, response, next) => {
  let workId;
  let submissionType;
  let submissionId;
  let decision;
  let comment;
  try {
    workId = positiveId(request.params.workId, 'workId');
    submissionType = request.body && request.body.submissionType;
    if (!['WORK_UPDATE', 'WEEKLY_REPORT', 'DAMAGE_REPAIR'].includes(submissionType)) {
      throw new HttpError(400, 'submissionType is invalid');
    }
    submissionId = positiveId(request.body && request.body.submissionId, 'submissionId');
    decision = request.body && request.body.decision;
    if (!['APPROVED', 'REJECTED'].includes(decision)) {
      throw new HttpError(400, 'decision must be APPROVED or REJECTED');
    }
    comment = optionalText(request.body && request.body.comment, 'comment');
    await assertWorkAccess(pool, request.user, workId);
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const submitterQueries = {
        WORK_UPDATE: {
          sql: 'SELECT submitted_by::text AS submitted_by FROM work_updates WHERE id = $1 AND work_id = $2',
        },
        WEEKLY_REPORT: {
          sql: 'SELECT submitted_by::text AS submitted_by FROM weekly_reports WHERE id = $1 AND work_id = $2',
        },
        DAMAGE_REPAIR: {
          sql: `SELECT repair.submitted_by::text AS submitted_by
                FROM damage_repair_submissions repair
                JOIN damage_records damage ON damage.id = repair.damage_record_id
                WHERE repair.id = $1 AND damage.work_id = $2`,
        },
      };
      const submission = await client.query(
        submitterQueries[submissionType].sql,
        [submissionId, workId],
      );
      if (!submission.rowCount) {
        throw new HttpError(404, 'Submission not found');
      }
      if (submission.rows[0].submitted_by === request.user.id) {
        throw new HttpError(403, 'A reviewer cannot decide their own submission');
      }
      const result = await client.query(
        `INSERT INTO review_decisions
           (work_id, submission_type, submission_id, decision, comment, decided_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [workId, submissionType, submissionId, decision, comment, request.user.id],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'review_decision',
        entityId: result.rows[0].id,
        action: 'REVIEW_DECIDED',
        newValues: { workId, submissionType, submissionId, decision, comment },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/issues', requireRole('FIELD_OFFICER', 'ADMIN'), async (request, response, next) => {
  let workId;
  let issue;
  try {
    workId = positiveId(request.params.id, 'id');
    const body = request.body || {};
    const bottleneck = requiredText(
      body.bottleneck ?? body.description ?? body.title,
      'bottleneck',
    );
    issue = {
      title: optionalText(body.title, 'title', 300) || 'Bottleneck',
      description: bottleneck,
      bottleneck,
      ownerUserId: optionalUserId(
        body.actionOwnerId ?? body.ownerUserId,
        'actionOwnerId',
      ),
      dueDate: optionalDate(body.dueDate, 'dueDate'),
    };
    await assertWorkAccess(
      pool,
      request.user,
      workId,
      {
        write: request.user.role === 'FIELD_OFFICER',
        allowAdmin: request.user.role === 'ADMIN',
      },
    );
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      await verifyActionOwner(client, workId, issue.ownerUserId);
      const result = await client.query(
        `INSERT INTO issues
           (work_id, title, description, owner_user_id, due_date, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [
          workId,
          issue.title,
          issue.description,
          issue.ownerUserId,
          issue.dueDate,
          request.user.id,
        ],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'issue',
        entityId: result.rows[0].id,
        action: 'ISSUE_CREATED',
        newValues: { workId, ...issue },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:workId/issues/:issueId/actions', requireRole('FIELD_OFFICER', 'ADMIN'), async (request, response, next) => {
  let workId;
  let issueId;
  let action;
  try {
    workId = positiveId(request.params.workId, 'workId');
    issueId = positiveId(request.params.issueId, 'issueId');
    const body = request.body || {};
    action = {
      description: requiredText(body.description, 'description'),
      ownerUserId: optionalUserId(body.ownerUserId, 'ownerUserId'),
      dueDate: optionalDate(body.dueDate, 'dueDate'),
    };
    await assertWorkAccess(
      pool,
      request.user,
      workId,
      { write: request.user.role === 'FIELD_OFFICER' },
    );
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const issue = await client.query(
        'SELECT id FROM issues WHERE id = $1 AND work_id = $2',
        [issueId, workId],
      );
      if (!issue.rowCount) {
        throw new HttpError(404, 'Issue not found');
      }
      await verifyActionOwner(client, workId, action.ownerUserId);
      const result = await client.query(
        `INSERT INTO actions
           (issue_id, description, owner_user_id, due_date, created_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [
          issueId,
          action.description,
          action.ownerUserId,
          action.dueDate,
          request.user.id,
        ],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'action',
        entityId: result.rows[0].id,
        action: 'ACTION_CREATED',
        newValues: { workId, issueId, ...action },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:workId/actions/:actionId/closures', requireRole('FIELD_OFFICER', 'ADMIN'), async (request, response, next) => {
  let workId;
  let actionId;
  let proofFileId;
  try {
    workId = positiveId(request.params.workId, 'workId');
    actionId = positiveId(request.params.actionId, 'actionId');
    proofFileId = positiveId(request.body && request.body.proofFileId, 'proofFileId');
    await assertWorkAccess(
      pool,
      request.user,
      workId,
      { write: request.user.role === 'FIELD_OFFICER' },
    );
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const action = await client.query(
        `SELECT a.id FROM actions a
         JOIN issues i ON i.id = a.issue_id
         WHERE a.id = $1 AND i.work_id = $2`,
        [actionId, workId],
      );
      if (!action.rowCount) {
        throw new HttpError(404, 'Action not found');
      }
      await verifyWorkFile(client, proofFileId, workId, 'CLOSURE_PROOF');
      const result = await client.query(
        `INSERT INTO action_closures (action_id, proof_file_id, closed_by)
         VALUES ($1, $2, $3)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [actionId, proofFileId, request.user.id],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'action_closure',
        entityId: result.rows[0].id,
        action: 'ACTION_CLOSED',
        newValues: { workId, actionId, proofFileId },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:workId/bills/:billId/holding', async (request, response, next) => {
  let workId;
  let billId;
  let holding;
  try {
    workId = positiveId(request.params.workId, 'workId');
    billId = positiveId(request.params.billId, 'billId');
    const body = request.body || {};
    holding = {
      desk: optionalText(body.desk, 'desk', 200),
      bottleneck: optionalText(body.bottleneck, 'bottleneck', 2000),
      actionOwnerId: optionalUserId(body.actionOwnerId, 'actionOwnerId'),
      dueDate: optionalDate(body.dueDate, 'dueDate'),
    };
    if (Object.values(holding).every((value) => value === null)) {
      throw new HttpError(400, 'At least one bill-holding detail is required');
    }
    await assertWorkAccess(
      pool,
      request.user,
      workId,
      { write: request.user.role === 'FIELD_OFFICER' },
    );
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const bill = await client.query(
        'SELECT id FROM bills WHERE id = $1 AND work_id = $2',
        [billId, workId],
      );
      if (!bill.rowCount) {
        throw new HttpError(404, 'Bill not found');
      }
      await verifyActionOwner(client, workId, holding.actionOwnerId);
      const result = await client.query(
        `INSERT INTO bill_holding_events
           (bill_id, desk, bottleneck, action_owner_id, due_date, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [
          billId,
          holding.desk,
          holding.bottleneck,
          holding.actionOwnerId,
          holding.dueDate,
          request.user.id,
        ],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'bill_holding',
        entityId: result.rows[0].id,
        action: 'BILL_HOLDING_UPDATED',
        newValues: { workId, billId, ...holding },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/officers', requireRole('ADMIN'), async (request, response, next) => {
  let workId;
  let userId;
  const action = request.body && request.body.action;
  try {
    workId = positiveId(request.params.id, 'id');
    userId = positiveId(request.body && request.body.userId, 'userId');
    if (!['GRANT', 'REVOKE'].includes(action)) {
      throw new HttpError(400, 'action must be GRANT or REVOKE');
    }
    await assertWorkAccess(pool, request.user, workId, { allowAdmin: true });
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const officer = await client.query(
        `SELECT u.id::text AS id, r.code AS role
         FROM users u JOIN roles r ON r.id = u.role_id
         WHERE u.id = $1 AND u.is_active = true FOR UPDATE OF u`,
        [userId],
      );
      if (
        !officer.rowCount
        || !['EA', 'AE_AEE', 'DEE', 'EE', 'FIELD_OFFICER'].includes(officer.rows[0].role)
      ) {
        throw new HttpError(400, 'userId must refer to an active EA, AE_AEE, DEE, or EE');
      }
      const assignmentRole = officer.rows[0].role === 'FIELD_OFFICER'
        ? 'EA'
        : officer.rows[0].role;
      const active = await client.query(
        `SELECT id::text AS id, user_id::text AS "userId"
         FROM officer_assignments
         WHERE work_id = $1 AND role = $2 AND action = 'GRANT'
           AND valid_from <= CURRENT_TIMESTAMP
           AND (valid_to IS NULL OR valid_to > CURRENT_TIMESTAMP)
         ORDER BY valid_from DESC, id DESC
         LIMIT 1 FOR UPDATE`,
        [workId, assignmentRole],
      );
      if (action === 'GRANT' && active.rowCount && active.rows[0].userId === userId) {
        throw new HttpError(409, 'Officer is already assigned to this work');
      }
      if (action === 'REVOKE' && (!active.rowCount || active.rows[0].userId !== userId)) {
        throw new HttpError(409, 'Officer does not have an active assignment for this role');
      }
      if (active.rowCount) {
        await client.query(
          `UPDATE officer_assignments
           SET valid_to = now()
           WHERE id = $1`,
          [active.rows[0].id],
        );
      }
      if (action === 'REVOKE') {
        await writeAudit(client, {
          actorUserId: request.user.id,
          entityType: 'officer_assignment',
          entityId: active.rows[0].id,
          action: 'WORK_OFFICER_REVOKE',
          newValues: { workId, userId, role: assignmentRole },
        });
        return { id: active.rows[0].id, userId, role: assignmentRole, action };
      }
      const result = await client.query(
        `INSERT INTO officer_assignments
           (work_id, user_id, action, created_by, role, valid_from)
         VALUES ($1, $2, $3, $4, $5, now())
         RETURNING id::text AS id, created_at AS "createdAt",
                   valid_from AS "validFrom", valid_to AS "validTo"`,
        [workId, userId, action, request.user.id, assignmentRole],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'officer_assignment',
        entityId: result.rows[0].id,
        action: `WORK_OFFICER_${action}`,
        newValues: { workId, userId, action, role: assignmentRole },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/habitations', requireRole('ADMIN'), async (request, response, next) => {
  let workId;
  let habitationId;
  const action = request.body && request.body.action;
  try {
    workId = positiveId(request.params.id, 'id');
    habitationId = positiveId(request.body && request.body.habitationId, 'habitationId');
    if (!['LINK', 'UNLINK'].includes(action)) {
      throw new HttpError(400, 'action must be LINK or UNLINK');
    }
    await assertWorkAccess(pool, request.user, workId);
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const habitation = await client.query(
        'SELECT id FROM habitations WHERE id = $1 FOR KEY SHARE',
        [habitationId],
      );
      if (!habitation.rowCount) {
        throw new HttpError(404, 'Habitation not found');
      }
      const latest = await client.query(
        `SELECT action FROM work_habitations
         WHERE work_id = $1 AND habitation_id = $2
         ORDER BY id DESC LIMIT 1`,
        [workId, habitationId],
      );
      if (
        (action === 'LINK' && latest.rows[0]?.action === 'LINK')
        || (action === 'UNLINK' && (!latest.rowCount || latest.rows[0].action !== 'LINK'))
      ) {
        throw new HttpError(409, action === 'LINK'
          ? 'Habitation is already linked to this work'
          : 'Habitation is not linked to this work');
      }
      const result = await client.query(
        `INSERT INTO work_habitations (work_id, habitation_id, action, created_by)
         VALUES ($1, $2, $3, $4)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [workId, habitationId, action, request.user.id],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'work_habitation',
        entityId: result.rows[0].id,
        action: `WORK_HABITATION_${action}`,
        newValues: { workId, habitationId, action },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.put(
  '/:id/files',
  async (request, _response, next) => {
    try {
      request.workId = positiveId(request.params.id, 'id');
      await assertWorkAccess(pool, request.user, request.workId, { write: true });
      next();
    } catch (error) {
      next(error);
    }
  },
  express.raw({ type: () => true, limit: MAX_FILE_BYTES }),
  async (request, response, next) => {
    const mediaType = (request.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const filename = request.get('x-file-name');
    const category = request.get('x-file-category');
    const capturedAtValue = request.get('x-captured-at');
    let capturedAt = null;
    if (!MIME_TYPES.has(mediaType)) {
      next(new HttpError(415, 'Only JPEG, PNG, WebP, and PDF files are accepted'));
      return;
    }
    if (
      typeof filename !== 'string'
      || !filename.trim()
      || filename.length > 255
      || /[\r\n\0]/.test(filename)
    ) {
      next(new HttpError(400, 'X-File-Name must contain 1 to 255 safe characters'));
      return;
    }
    if (!['PHOTO', 'REPORT', 'CLOSURE_PROOF'].includes(category)) {
      next(new HttpError(400, 'X-File-Category must be PHOTO, REPORT, or CLOSURE_PROOF'));
      return;
    }
    if (!Buffer.isBuffer(request.body) || request.body.length < 1 || request.body.length > MAX_FILE_BYTES) {
      next(new HttpError(400, 'File body must contain 1 to 25 MiB'));
      return;
    }
    if (!matchesFileSignature(request.body, mediaType)) {
      next(new HttpError(415, 'File content does not match its declared media type'));
      return;
    }
    if (capturedAtValue) {
      const parsed = new Date(capturedAtValue);
      if (Number.isNaN(parsed.getTime())) {
        next(new HttpError(400, 'X-Captured-At must be a valid timestamp'));
        return;
      }
      capturedAt = parsed.toISOString();
    }

    const objectKey = `works/${request.workId}/${randomUUID()}`;
    let uploaded = false;
    try {
      const storage = storageClient();
      const { bucket } = getStorageConfig();
      await storage.send(new PutObjectCommand({
        Bucket: bucket,
        Key: objectKey,
        Body: request.body,
        ContentType: mediaType,
      }));
      uploaded = true;
      const result = await inTransaction(async (client) => {
        const file = await client.query(
          `INSERT INTO work_files
             (work_id, object_key, original_filename, media_type, size_bytes, category, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id::text AS id, original_filename AS "originalFilename",
                     media_type AS "mediaType", size_bytes::text AS "sizeBytes",
                     category, created_at AS "createdAt"`,
          [
            request.workId,
            objectKey,
            filename.trim(),
            mediaType,
            request.body.length,
            category,
            request.user.id,
          ],
        );
        if (category === 'PHOTO') {
          await client.query(
            `INSERT INTO photos (work_id, work_file_id, captured_at, uploaded_by)
             VALUES ($1, $2, $3, $4)`,
            [request.workId, file.rows[0].id, capturedAt, request.user.id],
          );
        }
        await writeAudit(client, {
          actorUserId: request.user.id,
          entityType: 'work_file',
          entityId: file.rows[0].id,
          action: 'WORK_FILE_UPLOADED',
          newValues: {
            workId: request.workId,
            filename: filename.trim(),
            mediaType,
            sizeBytes: request.body.length,
            category,
          },
        });
        return file.rows[0];
      });
      response.status(201).json({
        data: {
          ...result,
          downloadPath: `/api/v1/works/${request.workId}/files/${result.id}`,
        },
      });
    } catch (error) {
      if (uploaded) {
        try {
          const { bucket } = getStorageConfig();
          await storageClient().send(new DeleteObjectCommand({
            Bucket: bucket,
            Key: objectKey,
          }));
        } catch (cleanupError) {
          console.error('Unable to remove an unrecorded private work file', cleanupError);
          next(new AggregateError([error, cleanupError], 'File upload failed and storage cleanup failed'));
          return;
        }
      }
      next(error);
    }
  },
);

router.get('/:workId/files/:fileId', async (request, response, next) => {
  let workId;
  let fileId;
  try {
    workId = positiveId(request.params.workId, 'workId');
    fileId = positiveId(request.params.fileId, 'fileId');
    await assertWorkAccess(pool, request.user, workId);
  } catch (error) {
    next(error);
    return;
  }

  try {
    const file = await pool.query(
      `SELECT object_key, original_filename, media_type
       FROM work_files WHERE id = $1 AND work_id = $2`,
      [fileId, workId],
    );
    if (!file.rowCount) {
      throw new HttpError(404, 'Work file not found');
    }
    const { bucket } = getStorageConfig();
    const object = await storageClient().send(new GetObjectCommand({
      Bucket: bucket,
      Key: file.rows[0].object_key,
    }));
    response.set({
      'Content-Type': file.rows[0].media_type,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.rows[0].original_filename)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    await pipeline(object.Body, response);
  } catch (error) {
    if (response.headersSent) {
      response.destroy(error);
    } else {
      next(error);
    }
  }
});

module.exports = router;
