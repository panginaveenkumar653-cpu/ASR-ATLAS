const express = require('express');
const pool = require('../db/pool');
const { getConfig } = require('../config');
const { HttpError } = require('../errors');
const { authenticate } = require('../middleware/authenticate');
const { parseSharedFilters, buildSharedWhere } = require('../filters/shared-filters');
const { createCsv, createXlsxBuffer } = require('../exports/safe-exports');
const { writeAudit } = require('../audit');
const { scopeFor } = require('../auth/scope-for');

const router = express.Router();
const QUEUES = new Set([
  'missing_reports',
  'delayed',
  'stalled',
  'unpaid_certified_bills',
  'returned_reports',
  'awaiting_handover',
]);

function reportingWeek(config = getConfig()) {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: config.reportingWeekTimezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const local = new Date(Date.UTC(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day),
    0,
  ));
  const isoWeekday = new Intl.DateTimeFormat('en-US', {
    timeZone: config.reportingWeekTimezone,
    weekday: 'short',
  }).format(now);
  const weekdayMap = { Sun: 7, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const isoCurrent = weekdayMap[isoWeekday];
  const offset = (isoCurrent - config.reportingWeekStartDay + 7) % 7;
  local.setUTCDate(local.getUTCDate() - offset);
  local.setUTCHours(config.reportingWeekStartHour, 0, 0, 0);
  const toUtcInstant = (desired) => {
    let candidate = desired.getTime();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const candidateParts = new Intl.DateTimeFormat('en-US', {
        timeZone: config.reportingWeekTimezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(new Date(candidate));
      const candidateValues = Object.fromEntries(
        candidateParts.map((part) => [part.type, part.value]),
      );
      const representedUtc = Date.UTC(
        Number(candidateValues.year),
        Number(candidateValues.month) - 1,
        Number(candidateValues.day),
        Number(candidateValues.hour),
      );
      const difference = representedUtc - desired.getTime();
      candidate -= difference;
      if (difference === 0) {
        break;
      }
    }
    return new Date(candidate);
  };
  const start = toUtcInstant(local);
  const endLocal = new Date(local.getTime() + 7 * 24 * 60 * 60 * 1000);
  return {
    start,
    end: toUtcInstant(endLocal),
  };
}

function queueQuery(queueName, filters, user) {
  if (!QUEUES.has(queueName)) {
    throw new HttpError(400, 'Unknown dashboard queue');
  }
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
  const whereFilter = filter.whereSql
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
      SELECT links.work_id, h.gram_panchayat_id AS gp_id,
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
    work_base AS (
      SELECT w.*,
             latest.progress_percent AS latest_progress,
             latest.field_status AS latest_field_status,
             latest.created_at AS latest_progress_at,
             last_update.created_at AS last_progress_update_at,
             last_accepted_report.created_at AS last_accepted_report_at,
             approved_handover.id AS approved_handover_id,
             approved_extension.approved_target_date AS approved_target_date
      FROM works w
      LEFT JOIN LATERAL (
        SELECT progress_percent, field_status, created_at
        FROM work_updates
        WHERE work_id = w.id
        ORDER BY id DESC LIMIT 1
      ) latest ON true
      LEFT JOIN LATERAL (
        SELECT created_at
        FROM work_updates
        WHERE work_id = w.id
        ORDER BY id DESC LIMIT 1
      ) last_update ON true
      LEFT JOIN LATERAL (
        SELECT created_at
        FROM field_reports
        WHERE work_id = w.id AND status = 'accepted'
        ORDER BY created_at DESC LIMIT 1
      ) last_accepted_report ON true
      LEFT JOIN LATERAL (
        SELECT h.id
        FROM handover_requests hr
        JOIN handovers h ON h.request_id = hr.id
        WHERE hr.work_id = w.id AND h.decision = 'APPROVED'
        ORDER BY h.id DESC LIMIT 1
      ) approved_handover ON true
      LEFT JOIN LATERAL (
        SELECT ed.approved_target_date
        FROM extensions e
        JOIN extension_decisions ed ON ed.extension_id = e.id
        WHERE e.work_id = w.id AND ed.decision = 'APPROVED'
        ORDER BY ed.id DESC LIMIT 1
      ) approved_extension ON true
    ),
    eligible AS (
      SELECT DISTINCT w.id
      FROM work_base w
      LEFT JOIN active_links hl ON hl.work_id = w.id
      LEFT JOIN active_officers oa ON oa.work_id = w.id
      WHERE ${scope.sql}
      ${whereFilter}
    )
  `;

  return { ctes, values };
}

function queueSelect(queueName, ctes, values, week, limit = null, offset = 0) {
  const pageValues = [...values];
  let sql;
  let columns;

  if (queueName === 'missing_reports') {
    const weekStartIndex = pageValues.push(week.start.toISOString());
    const weekEndIndex = pageValues.push(week.end.toISOString());
    sql = `
      ${ctes}
      SELECT w.id::text AS "workId",
             COALESCE(w.work_number, 'Not recorded') AS "workNumber",
             COALESCE(w.name, 'Not recorded') AS "workName",
             COALESCE(w.source_status, 'Not recorded') AS status,
             'Missing report' AS reason
      FROM eligible e
      JOIN work_base w ON w.id = e.id
      WHERE w.latest_progress IS DISTINCT FROM 100
        AND w.approved_handover_id IS NULL
        AND NOT EXISTS (
          SELECT 1
          FROM field_reports fr
          WHERE fr.work_id = w.id
            AND fr.created_at >= $${weekStartIndex}
            AND fr.created_at < $${weekEndIndex}
        )
      ORDER BY w.id`;
    columns = [
      { key: 'workId', header: 'Work ID' },
      { key: 'workNumber', header: 'Work Number' },
      { key: 'workName', header: 'Work Name' },
      { key: 'status', header: 'Status' },
      { key: 'reason', header: 'Reason' },
    ];
  } else if (queueName === 'delayed') {
    sql = `
      ${ctes}
      SELECT w.id::text AS "workId",
             COALESCE(w.work_number, 'Not recorded') AS "workNumber",
             COALESCE(w.name, 'Not recorded') AS "workName",
             COALESCE(w.approved_target_date, w.original_target_date) AS "targetDate",
             'Target date passed' AS reason
      FROM eligible e
      JOIN work_base w ON w.id = e.id
      WHERE COALESCE(w.approved_target_date, w.original_target_date) IS NOT NULL
        AND COALESCE(w.approved_target_date, w.original_target_date) < CURRENT_DATE
        AND w.latest_progress IS DISTINCT FROM 100
        AND w.approved_handover_id IS NULL
      ORDER BY "targetDate", w.id`;
    columns = [
      { key: 'workId', header: 'Work ID' },
      { key: 'workNumber', header: 'Work Number' },
      { key: 'workName', header: 'Work Name' },
      { key: 'targetDate', header: 'Target Date' },
      { key: 'reason', header: 'Reason' },
    ];
  } else if (queueName === 'stalled') {
    sql = `
      ${ctes}
      SELECT w.id::text AS "workId",
             COALESCE(w.work_number, 'Not recorded') AS "workNumber",
             COALESCE(w.name, 'Not recorded') AS "workName",
             GREATEST(
               COALESCE(w.last_progress_update_at, '-infinity'),
               COALESCE(w.last_accepted_report_at, '-infinity')
             ) AS "lastActivityAt",
             'No progress update or accepted report for 30 days' AS reason
      FROM eligible e
      JOIN work_base w ON w.id = e.id
      WHERE w.latest_progress IS DISTINCT FROM 100
        AND w.approved_handover_id IS NULL
        AND (
          w.last_progress_update_at IS NOT NULL
          OR w.last_accepted_report_at IS NOT NULL
        )
        AND GREATEST(
          w.last_progress_update_at,
          w.last_accepted_report_at
        ) < now() - interval '30 days'
      ORDER BY "lastActivityAt", w.id`;
    columns = [
      { key: 'workId', header: 'Work ID' },
      { key: 'workNumber', header: 'Work Number' },
      { key: 'workName', header: 'Work Name' },
      { key: 'lastActivityAt', header: 'Last Activity' },
      { key: 'reason', header: 'Reason' },
    ];
  } else if (queueName === 'unpaid_certified_bills') {
    sql = `
      ${ctes},
      latest_bill_events AS (
        SELECT bill_id, state, net_amount_passed,
               row_number() OVER (
                 PARTITION BY bill_id ORDER BY id DESC
               ) AS position
        FROM bill_events
      ),
      unpaid AS (
        SELECT b.id AS bill_id, b.work_id,
               COALESCE(sum(p.amount), 0)::numeric AS paid_amount,
               latest.net_amount_passed
        FROM bills b
        JOIN latest_bill_events latest
          ON latest.bill_id = b.id
         AND latest.position = 1
        LEFT JOIN payments p ON p.bill_id = b.id
        WHERE latest.state = 'CERTIFIED'
          AND latest.net_amount_passed IS NOT NULL
        GROUP BY b.id, b.work_id, latest.net_amount_passed
        HAVING latest.net_amount_passed - COALESCE(sum(p.amount), 0) > 0
      )
      SELECT w.id::text AS "workId",
             b.bill_id::text AS "billId",
             COALESCE(w.work_number, 'Not recorded') AS "workNumber",
             COALESCE(w.name, 'Not recorded') AS "workName",
             b.net_amount_passed::text AS "certifiedAmount",
             b.paid_amount::text AS "paidAmount",
             (b.net_amount_passed - b.paid_amount)::text AS "pendingAmount",
             'Certified but unpaid' AS reason
      FROM eligible e
      JOIN work_base w ON w.id = e.id
      JOIN unpaid b ON b.work_id = w.id
      ORDER BY "pendingAmount" DESC, w.id, b.bill_id`;
    columns = [
      { key: 'workId', header: 'Work ID' },
      { key: 'billId', header: 'Bill ID' },
      { key: 'workNumber', header: 'Work Number' },
      { key: 'workName', header: 'Work Name' },
      { key: 'certifiedAmount', header: 'Certified Amount' },
      { key: 'paidAmount', header: 'Paid Amount' },
      { key: 'pendingAmount', header: 'Pending Amount' },
      { key: 'reason', header: 'Reason' },
    ];
  } else if (queueName === 'returned_reports') {
    sql = `
      ${ctes}
      SELECT fr.report_uuid::text AS "reportUuid",
             fr.work_id::text AS "workId",
             COALESCE(w.work_number, 'Not recorded') AS "workNumber",
             COALESCE(w.name, 'Not recorded') AS "workName",
             CASE
               WHEN EXISTS (
                 SELECT 1
                 FROM field_photos fp
                 WHERE fp.report_uuid = fr.report_uuid
                   AND fp.status IN ('requires_retake', 'review_duplicate')
               ) THEN 'Retake or photo review required'
               ELSE 'Returned by reviewer'
             END AS reason,
             fr.created_at AS "submittedAt"
      FROM eligible e
      JOIN work_base w ON w.id = e.id
      JOIN field_reports fr ON fr.work_id = w.id
      WHERE (
        fr.status = 'returned'
        OR EXISTS (
          SELECT 1
          FROM field_photos fp
          WHERE fp.report_uuid = fr.report_uuid
            AND fp.status IN ('requires_retake', 'review_duplicate')
        )
      )
        AND NOT EXISTS (
          SELECT 1
          FROM field_reports replacement
          WHERE replacement.supersedes_report_uuid = fr.report_uuid
        )
      ORDER BY fr.created_at DESC, fr.report_uuid`;
    columns = [
      { key: 'reportUuid', header: 'Report UUID' },
      { key: 'workId', header: 'Work ID' },
      { key: 'workNumber', header: 'Work Number' },
      { key: 'workName', header: 'Work Name' },
      { key: 'reason', header: 'Reason' },
      { key: 'submittedAt', header: 'Submitted At' },
    ];
  } else {
    sql = `
      ${ctes}
      SELECT w.id::text AS "workId",
             COALESCE(w.work_number, 'Not recorded') AS "workNumber",
             COALESCE(w.name, 'Not recorded') AS "workName",
             'Latest progress 100% with no approved handover' AS reason
      FROM eligible e
      JOIN work_base w ON w.id = e.id
      WHERE w.latest_progress = 100
        AND w.approved_handover_id IS NULL
      ORDER BY w.id`;
    columns = [
      { key: 'workId', header: 'Work ID' },
      { key: 'workNumber', header: 'Work Number' },
      { key: 'workName', header: 'Work Name' },
      { key: 'reason', header: 'Reason' },
    ];
  }

  if (limit !== null) {
    const limitIndex = pageValues.push(limit);
    const offsetIndex = pageValues.push(offset);
    return {
      sql: `${sql}\nLIMIT $${limitIndex} OFFSET $${offsetIndex}`,
      countSql: `WITH result AS (${sql}) SELECT count(*)::text AS total FROM result`,
      values: pageValues,
      countValues: pageValues.slice(0, pageValues.length - 2),
      columns,
    };
  }
  return {
    sql,
    countSql: `WITH result AS (${sql}) SELECT count(*)::text AS total FROM result`,
    values: pageValues,
    countValues: pageValues,
    columns,
  };
}

router.use(authenticate);

router.get('/queues', async (request, response, next) => {
  try {
    const filters = parseSharedFilters(request.query);
    const config = getConfig();
    const week = reportingWeek(config);
    const limit = request.query.limit === undefined ? 50 : Number(request.query.limit);
    const offset = request.query.offset === undefined ? 0 : Number(request.query.offset);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new HttpError(400, 'limit must be an integer from 1 to 100');
    }
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new HttpError(400, 'offset must be a non-negative integer');
    }

    const summary = {};
    for (const queueName of QUEUES) {
      const { ctes, values } = queueQuery(queueName, filters, request.user);
      const query = queueSelect(queueName, ctes, values, week, limit, offset);
      const count = await pool.query(query.countSql, query.countValues);
      summary[queueName] = Number(count.rows[0].total);
    }
    response.json({
      data: summary,
      reportingWeek: {
        timezone: config.reportingWeekTimezone,
        start: week.start.toISOString(),
        end: week.end.toISOString(),
        provisional: true,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.get('/queues/:queueName', async (request, response, next) => {
  let filters;
  let limit;
  let offset;
  try {
    if (!QUEUES.has(request.params.queueName)) {
      throw new HttpError(404, 'Dashboard queue not found');
    }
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
    const config = getConfig();
    const week = reportingWeek(config);
    const { ctes, values } = queueQuery(request.params.queueName, filters, request.user);
    const query = queueSelect(request.params.queueName, ctes, values, week, limit, offset);
    const [count, rows] = await Promise.all([
      pool.query(query.countSql, query.countValues),
      pool.query(query.sql, query.values),
    ]);
    response.json({
      data: rows.rows,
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

router.get('/queues/:queueName/export', async (request, response, next) => {
  if (!QUEUES.has(request.params.queueName)) {
    next(new HttpError(404, 'Dashboard queue not found'));
    return;
  }
  let filters;
  try {
    filters = parseSharedFilters(request.query);
  } catch (error) {
    next(error);
    return;
  }

  const format = request.query.format || 'csv';
  if (!['csv', 'xlsx'].includes(format)) {
    next(new HttpError(400, 'format must be csv or xlsx'));
    return;
  }
  try {
    const config = getConfig();
    const week = reportingWeek(config);
    const { ctes, values } = queueQuery(request.params.queueName, filters, request.user);
    const query = queueSelect(request.params.queueName, ctes, values, week);
    const rows = await pool.query(query.sql, query.values);
    if (format === 'xlsx') {
      const buffer = await createXlsxBuffer(rows.rows, query.columns);
      response.set({
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${request.params.queueName}.xlsx"`,
        'Cache-Control': 'private, no-store',
      });
      response.send(buffer);
      return;
    }
    const csv = createCsv(rows.rows, query.columns);
    response.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${request.params.queueName}.csv"`,
      'Cache-Control': 'private, no-store',
    });
    response.send(csv);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
