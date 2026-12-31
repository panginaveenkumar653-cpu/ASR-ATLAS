const express = require('express');
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const { formidable } = require('formidable');
const { GetObjectCommand, HeadObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { z } = require('zod');
const pool = require('../db/pool');
const { getStorageConfig } = require('../config');
const { HttpError } = require('../errors');
const { authenticate, requireRole } = require('../middleware/authenticate');
const { writeAudit } = require('../audit');
const { storageClient } = require('../storage/private-storage');
const { appStatus } = require('./work-file-logic');
const {
  classifyGps,
  contentHash,
  parseDeviceTimestamp,
  reportingWeekBounds,
} = require('./field-sync-logic');

const router = express.Router();
const MAX_PHOTO_BYTES = 25 * 1024 * 1024;
const MAX_PHOTO_AGE_MS = 24 * 60 * 60 * 1000;
const CLOCK_DRIFT_LIMIT_MS = 5 * 60 * 1000;
const positiveId = z.coerce.number().int().positive();
const uuidSchema = z.string().uuid().transform((value) => value.toLowerCase());
const decimalInput = z.union([
  z.string().trim().regex(/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/),
  z.number().finite().nonnegative(),
]).transform(String);

router.use(authenticate);

function objectValue(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

function configuredNumber(value, name) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new HttpError(503, `Field app_config setting ${name} is missing or invalid`);
  }
  return parsed;
}

async function loadFieldSettings(db = pool) {
  const result = await db.query(
    `SELECT key, value_json
     FROM app_config
     WHERE key IN ('reporting_week', 'field_sync')`,
  );
  const rows = Object.fromEntries(result.rows.map((row) => [row.key, row.value_json]));
  const week = objectValue(rows.reporting_week);
  const sync = objectValue(rows.field_sync);
  if (!week || !sync) {
    throw new HttpError(
      503,
      'Field app_config must define reporting_week and field_sync before field sync is available',
    );
  }
  const startDay = Number(week.startDay);
  const startHour = Number(week.startHour);
  const timeZone = week.timeZone || week.timezone;
  if (
    !Number.isInteger(startDay) || startDay < 1 || startDay > 7
    || !Number.isInteger(startHour) || startHour < 0 || startHour > 23
    || timeZone !== 'Asia/Kolkata'
  ) {
    throw new HttpError(
      503,
      'Field app_config reporting_week must set startDay (1-7), startHour (0-23), and timeZone Asia/Kolkata',
    );
  }
  try {
    new Intl.DateTimeFormat('en', { timeZone });
  } catch {
    throw new HttpError(503, 'Field app_config reporting_week has an invalid time zone');
  }
  return {
    reportingWeek: { startDay, startHour, timeZone },
    gpsDistanceLimitMeters: configuredNumber(
      sync.gpsDistanceLimitMeters,
      'field_sync.gpsDistanceLimitMeters',
    ),
  };
}

async function fieldAssignmentState(db, userId, workId, captureTime) {
  const result = await db.query(
    `SELECT w.id::text AS id,
            EXISTS (
              SELECT 1
              FROM officer_assignments oa
              WHERE oa.work_id = w.id
                AND oa.user_id = $2
                AND oa.role IN ('EA', 'FIELD_OFFICER')
                AND oa.action = 'GRANT'
                AND oa.valid_from <= CURRENT_TIMESTAMP
                AND (oa.valid_to IS NULL OR oa.valid_to > CURRENT_TIMESTAMP)
            ) AS assigned_today,
            EXISTS (
              SELECT 1
              FROM officer_assignments oa
              WHERE oa.work_id = w.id
                AND oa.user_id = $2
                AND oa.role IN ('EA', 'FIELD_OFFICER')
                AND oa.action = 'GRANT'
                AND oa.valid_from <= $3::timestamptz
                AND (oa.valid_to IS NULL OR oa.valid_to > $3::timestamptz)
            ) AS assigned_at_capture
     FROM works w
     WHERE w.id = $1 AND w.is_test = false`,
    [workId, userId, captureTime],
  );
  if (!result.rowCount) throw new HttpError(404, 'Work not found');
  const state = result.rows[0];
  const isPastOrPresentCapture = new Date(captureTime).getTime() <= Date.now();
  if (
    !state.assigned_today
    && (!state.assigned_at_capture || !isPastOrPresentCapture)
  ) {
    await db.query(
      `INSERT INTO audit_log
         (actor_user_id, entity_type, entity_id, action)
       VALUES ($1, 'work', $2, 'FIELD_SYNC_ACCESS_DENIED')`,
      [userId, workId],
    );
    throw new HttpError(403, 'You are not assigned to this work today or at capture time');
  }
  return {
    assignedToday: state.assigned_today,
    assignedAtCapture: state.assigned_at_capture,
  };
}

function appendReviewFlags(flags, names) {
  for (const name of names) {
    if (name && !flags.includes(name)) flags.push(name);
  }
}

function timeReviewFlags(deviceTime, receivedAt, assignment) {
  const flags = [];
  const drift = receivedAt.getTime() - deviceTime.getTime();
  if (drift < 0) flags.push('future_device_time');
  if (Math.abs(drift) > CLOCK_DRIFT_LIMIT_MS) flags.push('large_clock_difference');
  if (drift > MAX_PHOTO_AGE_MS) flags.push('old_photo');
  if (!assignment.assignedToday) flags.push('not_assigned_today');
  if (!assignment.assignedAtCapture) flags.push('not_assigned_at_capture');
  return flags;
}

async function gpsAssessment(db, viewpointId, location, accuracyMeters, limitMeters) {
  if (!location) {
    return { flag: 'not_available', distanceMeters: null, hasMappedLocation: false };
  }
  const target = await db.query(
    `SELECT CASE
              WHEN building_point IS NOT NULL THEN
                ST_Distance(ST_GeomFromEWKT($2)::geography, building_point::geography)
              WHEN road_line IS NOT NULL THEN
                ST_Distance(ST_GeomFromEWKT($2)::geography, road_line::geography)
              WHEN location IS NOT NULL THEN
                ST_Distance(ST_GeomFromEWKT($2)::geography, location::geography)
              ELSE NULL
            END::double precision AS distance_meters,
            (building_point IS NOT NULL OR location IS NOT NULL OR road_line IS NOT NULL) AS mapped
     FROM fixed_viewpoints
     WHERE id = $1`,
    [viewpointId, location],
  );
  if (!target.rowCount) throw new HttpError(404, 'Fixed viewpoint not found');
  const distanceMeters = target.rows[0].distance_meters === null
    ? null
    : Number(target.rows[0].distance_meters);
  return {
    flag: classifyGps({
      distanceMeters,
      accuracyMeters,
      limitMeters,
      hasFix: true,
      hasMappedLocation: target.rows[0].mapped,
    }),
    distanceMeters,
    hasMappedLocation: target.rows[0].mapped,
  };
}

function jsonGeometry(value) {
  if (!value) return null;
  return typeof value === 'string' ? JSON.parse(value) : value;
}

router.get('/field/my-round', requireRole('EA', 'FIELD_OFFICER'), async (request, response, next) => {
  try {
    const settings = await loadFieldSettings();
    const week = reportingWeekBounds(new Date(), settings.reportingWeek);
    const result = await pool.query(
      `SELECT w.id::text AS id,
              w.work_number AS "workNumber",
              w.name AS "workName",
              w.source_status AS "sourceStatus",
              last_report.work_status AS "lastAcceptedWorkStatus",
              last_report.progress_percent::text AS "progressPercent",
              last_report.report_uuid::text AS "lastAcceptedReportId",
              last_report.device_time AS "lastAcceptedAt",
              last_visit.device_time AS "lastVisit",
              COALESCE(extension.approved_target_date, w.original_target_date) AS "dueDate",
              COALESCE((
                COALESCE(extension.approved_target_date, w.original_target_date)
                  < (CURRENT_TIMESTAMP AT TIME ZONE $2)::date
                AND COALESCE(last_report.progress_percent, 0) < 100
                AND transfer.transferred_on IS NULL
              ), false) AS overdue,
              transfer.transferred_on AS "transferredOn",
              (transfer.document_reference IS NOT NULL) AS "transferDocumentRecorded",
              COALESCE(villages.items, '[]'::jsonb) AS villages,
              COALESCE(viewpoints.items, '[]'::jsonb) AS viewpoints,
              returned.report_uuid::text AS "returnedReportId",
              returned.reason AS "returnReason",
              returned.deadline AS "returnDeadline"
       FROM works w
       LEFT JOIN LATERAL (
         SELECT fr.work_status, fr.progress_percent, fr.report_uuid, fr.device_time
         FROM field_reports fr
         WHERE fr.work_id = w.id AND fr.status = 'accepted'
         ORDER BY fr.device_time DESC, fr.created_at DESC, fr.id DESC
         LIMIT 1
       ) last_report ON true
       LEFT JOIN LATERAL (
         SELECT fr.device_time
         FROM field_reports fr
         WHERE fr.work_id = w.id
         ORDER BY fr.device_time DESC, fr.id DESC
         LIMIT 1
       ) last_visit ON true
       LEFT JOIN LATERAL (
         SELECT ed.approved_target_date
         FROM extensions e
         JOIN extension_decisions ed ON ed.extension_id = e.id
         WHERE e.work_id = w.id AND ed.decision = 'APPROVED'
         ORDER BY ed.id DESC
         LIMIT 1
       ) extension ON true
       LEFT JOIN LATERAL (
         SELECT h.transferred_on, h.document_reference
         FROM handover_requests hr
         JOIN handovers h ON h.request_id = hr.id
         WHERE hr.work_id = w.id
           AND h.decision = 'APPROVED'
           AND NULLIF(btrim(h.document_reference), '') IS NOT NULL
         ORDER BY h.id DESC
         LIMIT 1
       ) transfer ON true
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(jsonb_build_object(
                  'id', h.id::text,
                  'name', h.name,
                  'gramPanchayat', gp.name
                ) ORDER BY h.name, h.id) AS items
         FROM (
           SELECT DISTINCT ON (wh.habitation_id) wh.habitation_id, wh.id
           FROM work_habitations wh
           WHERE wh.work_id = w.id AND wh.is_test = false
           ORDER BY wh.habitation_id, wh.id DESC
         ) linked
         JOIN work_habitations wh ON wh.id = linked.id AND wh.action = 'LINK'
         JOIN habitations h ON h.id = linked.habitation_id
         LEFT JOIN gram_panchayats gp ON gp.id = h.gram_panchayat_id
       ) villages ON true
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(jsonb_build_object(
                  'id', fv.id::text,
                  'name', fv.name,
                  'point', CASE
                    WHEN fv.building_point IS NOT NULL
                      THEN ST_AsGeoJSON(fv.building_point, 6, 0)::jsonb
                    WHEN fv.location IS NOT NULL
                      THEN ST_AsGeoJSON(fv.location, 6, 0)::jsonb
                    ELSE NULL
                  END,
                  'roadLine', CASE
                    WHEN fv.road_line IS NULL THEN NULL
                    ELSE ST_AsGeoJSON(fv.road_line, 6, 0)::jsonb
                  END,
                  'lastAcceptedPhoto', CASE
                    WHEN latest_photo.id IS NULL THEN NULL
                    ELSE jsonb_build_object(
                      'id', latest_photo.id::text,
                      'capturedAt', latest_photo.captured_device_time,
                      'receivedAt', latest_photo.server_received_at,
                      'objectKey', latest_photo.object_key,
                      'mediaType', latest_photo.media_type
                    )
                  END
                ) ORDER BY fv.id) AS items
         FROM fixed_viewpoints fv
         LEFT JOIN LATERAL (
           SELECT fp.id, fp.captured_device_time, fp.server_received_at,
                    fp.created_at, wf.object_key, wf.media_type
           FROM field_photos fp
           JOIN work_files wf ON wf.id = fp.work_file_id
           JOIN field_reports accepted_report
             ON accepted_report.report_uuid = fp.report_uuid
            AND accepted_report.status = 'accepted'
           WHERE fp.work_id = w.id
             AND fp.viewpoint_id = fv.id
           ORDER BY fp.captured_device_time DESC, fp.id DESC
           LIMIT 1
         ) latest_photo ON true
         WHERE fv.work_id = w.id AND fv.active_to IS NULL
       ) viewpoints ON true
       LEFT JOIN LATERAL (
         SELECT fr.report_uuid, decision.reason, decision.deadline
         FROM field_reports fr
         LEFT JOIN LATERAL (
           SELECT d.reason, d.deadline
           FROM field_review_decisions d
           WHERE d.report_uuid = fr.report_uuid AND d.decision = 'returned'
           ORDER BY d.created_at DESC, d.id DESC
           LIMIT 1
         ) decision ON true
         WHERE fr.work_id = w.id AND fr.status = 'returned'
         ORDER BY fr.created_at DESC, fr.id DESC
         LIMIT 1
       ) returned ON true
       WHERE w.is_test = false
         AND EXISTS (
           SELECT 1
           FROM officer_assignments oa
           WHERE oa.work_id = w.id
             AND oa.user_id = $1
             AND oa.role IN ('EA', 'FIELD_OFFICER')
             AND oa.action = 'GRANT'
             AND oa.valid_from <= CURRENT_TIMESTAMP
             AND (oa.valid_to IS NULL OR oa.valid_to > CURRENT_TIMESTAMP)
         )
       ORDER BY w.id`,
      [request.user.id, settings.reportingWeek.timeZone],
    );
    const storage = result.rows.some((row) => row.viewpoints?.some(
      (viewpoint) => viewpoint.lastAcceptedPhoto,
    )) ? getStorageConfig() : null;
    const works = await Promise.all(result.rows.map(async (row) => {
      const progressPercent = row.progressPercent === null
        ? null
        : Number(row.progressPercent);
      const status = appStatus({
        progressPercent,
        mappedStatus: row.lastAcceptedWorkStatus || row.sourceStatus,
        transferDocumentRecorded: row.transferDocumentRecorded,
      });
      const viewpoints = await Promise.all((row.viewpoints || []).map(async (viewpoint) => {
        const photo = viewpoint.lastAcceptedPhoto;
        if (photo && storage) {
          photo.url = await getSignedUrl(
            storageClient(),
            new GetObjectCommand({ Bucket: storage.bucket, Key: photo.objectKey }),
            { expiresIn: 600 },
          );
          delete photo.objectKey;
        }
        return {
          ...viewpoint,
          point: jsonGeometry(viewpoint.point),
          roadLine: jsonGeometry(viewpoint.roadLine),
        };
      }));
      return {
        id: row.id,
        workNumber: row.workNumber,
        workName: row.workName,
        status,
        sourceStatus: row.sourceStatus,
        lastVisit: row.lastVisit,
        dueDate: row.dueDate,
        overdue: row.overdue,
        villages: row.villages,
        viewpoints,
        lastAcceptedReport: row.lastAcceptedReportId
          ? {
            id: row.lastAcceptedReportId,
            deviceTime: row.lastAcceptedAt,
            progressPercent,
          }
          : null,
        returnedReport: row.returnedReportId
          ? {
            id: row.returnedReportId,
            reason: row.returnReason,
            deadline: row.returnDeadline,
          }
          : null,
      };
    }));
    response.json({
      data: works,
      reportingWeek: {
        startDay: settings.reportingWeek.startDay,
        startHour: settings.reportingWeek.startHour,
        timeZone: settings.reportingWeek.timeZone,
        start: week.start.toISOString(),
        end: week.end.toISOString(),
        startDate: week.startDate,
        endDate: week.endDate,
      },
    });
  } catch (error) {
    next(error);
  }
});

function normalizedReportBody(body) {
  return {
    workId: body.workId ?? body.work_id,
    client_report_uuid: body.client_report_uuid,
    week: body.week,
    status: body.status ?? body.workStatus ?? body.work_status,
    deviceTime: body.deviceTime ?? body.device_time,
    timeZone: body.timeZone ?? body.time_zone,
    stage: body.stage,
    quantities: body.quantities,
    progress: body.progress ?? body.progressPercent ?? body.progress_percent,
    expenditure: body.expenditure,
    workDone: body.workDone ?? body.work_done,
    bottleneck: body.bottleneck,
    nextAction: body.nextAction ?? body.next_action,
    nextVisitDate: body.nextVisitDate ?? body.next_visit_date,
    noChangeReason: body.noChangeReason ?? body.no_change_reason,
    photoUuids: body.photoUuids ?? body.photo_uuids,
    correctsReportId: body.correctsReportId ?? body.corrects_report_id,
    haltedReason: body.haltedReason ?? body.halted_reason,
    actionOwnerId: body.actionOwnerId ?? body.action_owner_id,
  };
}

const reportInputSchema = z.object({
  workId: positiveId,
  client_report_uuid: uuidSchema,
  week: z.string().trim().optional(),
  status: z.string().trim().min(1).max(100),
  deviceTime: z.string().min(1),
  timeZone: z.string().trim().min(1).max(100),
  stage: z.string().trim().max(200).optional(),
  quantities: z.record(z.string(), z.unknown()).optional(),
  progress: decimalInput.refine((value) => Number(value) <= 100),
  expenditure: decimalInput.optional(),
  workDone: z.string().trim().max(4000).optional(),
  bottleneck: z.string().trim().max(4000).optional(),
  nextAction: z.string().trim().max(4000).optional(),
  nextVisitDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  noChangeReason: z.string().trim().max(4000).optional(),
  photoUuids: z.array(uuidSchema).default([]),
  correctsReportId: z.union([positiveId, uuidSchema]).optional(),
  haltedReason: z.string().trim().max(4000).optional(),
  actionOwnerId: positiveId.optional(),
}).strict();

function statusIs(status, expected) {
  return status.toLowerCase().replace(/[\s_-]+/g, '') === expected.toLowerCase().replace(/[\s_-]+/g, '');
}

async function loadReportPhotos(client, input, userId) {
  if (!input.photoUuids.length) return [];
  const result = await client.query(
    `SELECT id::text AS id,
            client_photo_uuid::text AS "clientPhotoUuid",
            report_uuid::text AS "clientReportUuid",
            work_id::text AS "workId",
            viewpoint_id::text AS "viewpointId",
            submitted_by::text AS "submittedBy",
            captured_device_time AS "deviceTime",
            device_time_zone AS "timeZone",
            gps_accuracy_meters::text AS "accuracyMeters",
            gps_flag AS "gpsFlag",
            gps_distance_meters::text AS "gpsDistanceMeters",
            review_flags AS "reviewFlags",
            ST_AsEWKT(gps) AS gps,
            mock_flag AS "mockFlag"
     FROM field_photos
     WHERE client_photo_uuid = ANY($1::uuid[])
       AND work_id = $2
       AND report_uuid = $3
       AND submitted_by = $4
     ORDER BY array_position($1::uuid[], client_photo_uuid)
     FOR KEY SHARE`,
    [input.photoUuids, input.workId, input.client_report_uuid, userId],
  );
  const found = new Set(result.rows.map((row) => row.clientPhotoUuid));
  const missing = input.photoUuids.filter((uuid) => !found.has(uuid));
  if (missing.length) {
    throw new HttpError(409, `Missing photo UUID(s): ${missing.join(', ')}`);
  }
  return result.rows;
}

router.post('/field/reports', requireRole('EA', 'FIELD_OFFICER'), async (request, response, next) => {
  let input;
  try {
    input = reportInputSchema.parse(normalizedReportBody(request.body));
    if (statusIs(input.status, 'Handed over')) {
      throw new HttpError(400, 'An engineer cannot set Handed over');
    }
    if (statusIs(input.status, 'Nothing changed') && !input.noChangeReason) {
      throw new HttpError(400, 'noChangeReason is required when Nothing changed');
    }
    if (
      statusIs(input.status, 'Halted')
      && !(input.haltedReason || input.bottleneck)
    ) {
      throw new HttpError(400, 'A halted work needs a reason');
    }
    if (statusIs(input.status, 'Halted') && !input.actionOwnerId) {
      throw new HttpError(400, 'A halted work needs an actionOwnerId');
    }
  } catch (error) {
    next(error instanceof z.ZodError ? new HttpError(
      400,
      error.issues[0]
        ? `${error.issues[0].path.join('.') || 'input'}: ${error.issues[0].message}`
        : 'Invalid input',
    ) : error);
    return;
  }

  let deviceTime;
  try {
    deviceTime = parseDeviceTimestamp(input.deviceTime, input.timeZone);
    if (!deviceTime) throw new HttpError(400, 'deviceTime must be a valid ISO timestamp');
    new Intl.DateTimeFormat('en', { timeZone: input.timeZone });
  } catch (error) {
    next(error instanceof RangeError ? new HttpError(400, 'timeZone is invalid') : error);
    return;
  }

  try {
    const settings = await loadFieldSettings();
    const week = reportingWeekBounds(deviceTime, settings.reportingWeek);
    const normalized = {
      ...input,
      deviceTime: deviceTime.toISOString(),
      timeZone: input.timeZone,
      photoUuids: input.photoUuids,
      correctsReportId: input.correctsReportId ?? null,
    };
    const submittedContentHash = contentHash(normalized);
    const result = await pool.connect();
    let started = false;
    let created;
    let statusCode = 201;
    try {
      await result.query('BEGIN');
      started = true;
      await result.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [input.client_report_uuid.toLowerCase()],
      );
      const assignment = await fieldAssignmentState(
        result,
        request.user.id,
        input.workId,
        deviceTime,
      );
      const prior = await result.query(
        `SELECT id::text AS id, submitted_by::text AS "submittedBy",
                work_id::text AS "workId", content_hash AS "contentHash",
                created_at AS "createdAt", review_flags AS "reviewFlags",
                week_start::text AS "weekStart", week_end::text AS "weekEnd"
         FROM field_reports
         WHERE client_report_uuid = $1
         FOR KEY SHARE`,
        [input.client_report_uuid],
      );
      if (prior.rowCount) {
        const row = prior.rows[0];
        if (
          row.submittedBy !== request.user.id
          || row.workId !== String(input.workId)
          || row.contentHash !== submittedContentHash
        ) {
          throw new HttpError(409, 'Client report UUID was already used with different content or by another user');
        }
        created = {
          id: row.id,
          clientReportUuid: input.client_report_uuid,
          workId: row.workId,
          status: 'Reported, awaiting review',
          createdAt: row.createdAt,
          reviewFlags: row.reviewFlags,
          weekStart: row.weekStart,
          weekEnd: row.weekEnd,
        };
        statusCode = 200;
      } else {
        const photos = await loadReportPhotos(result, input, request.user.id);
        if (
        (statusIs(input.status, 'Ongoing') || statusIs(input.status, 'Stalled'))
        && !photos.some((photo) => (
          photo.deviceTime
          && new Date(photo.deviceTime).getTime() <= deviceTime.getTime()
          && deviceTime.getTime() - new Date(photo.deviceTime).getTime() <= MAX_PHOTO_AGE_MS
        ))
      ) {
        throw new HttpError(400, 'Ongoing or stalled work needs a fresh photo');
      }

      let supersedesUuid = null;
      if (input.correctsReportId !== undefined) {
        const correction = await result.query(
          `SELECT report_uuid::text AS report_uuid
           FROM field_reports
           WHERE work_id = $1
             AND status = 'returned'
             AND (
               id::text = $2
               OR report_uuid::text = $2
             )
           FOR KEY SHARE`,
          [input.workId, String(input.correctsReportId)],
        );
        if (!correction.rowCount) {
          throw new HttpError(409, 'correctsReportId must reference a returned report for this work');
        }
        supersedesUuid = correction.rows[0].report_uuid;
      }

      const reviewFlags = timeReviewFlags(deviceTime, new Date(), assignment);
      if (input.week && input.week !== week.startDate) reviewFlags.push('reporting_week_mismatch');
      for (const photo of photos) appendReviewFlags(reviewFlags, photo.reviewFlags || []);
      if (photos.some((photo) => photo.gpsFlag === 'mismatch')) reviewFlags.push('gps_mismatch');
      if (photos.some((photo) => photo.gpsFlag === 'uncertain')) reviewFlags.push('gps_uncertain');
      const primaryPhoto = photos[0] || null;
      const gpsFlag = primaryPhoto?.gpsFlag || 'not_available';
      const gpsDistance = primaryPhoto?.gpsDistanceMeters || null;
      const gps = primaryPhoto?.gps || null;
      const inserted = await result.query(
        `INSERT INTO field_reports
           (report_uuid, client_report_uuid, work_id, viewpoint_id, submitted_by,
            device_time, server_time, gps, gps_accuracy_meters, stage, quantities,
            progress_percent, expenditure, work_done, bottleneck, next_action,
            no_change_reason, gps_distance_meters, gps_flag, work_status,
            halted_reason, action_owner_id, supersedes_report_uuid, content_hash,
            week_start, week_end, device_time_zone, review_flags, photo_uuids,
            next_visit_date, status)
         VALUES (
           $1, $1, $2, $3, $4, $5, CURRENT_TIMESTAMP,
           CASE WHEN $6::text IS NULL THEN NULL ELSE ST_GeomFromEWKT($6) END,
           $7, $8, $9::jsonb, $10, $11, $12, $13, $14, $15,
           $16, $17, $18, $19, $20, $21, $22, $23, $24, $25,
           $26::jsonb, $27::jsonb, $28, 'submitted'
         )
         ON CONFLICT (client_report_uuid) DO NOTHING
         RETURNING id::text AS id,
                   client_report_uuid::text AS "clientReportUuid",
                   work_id::text AS "workId",
                   status,
                   created_at AS "createdAt"`,
        [
          input.client_report_uuid,
          input.workId,
          primaryPhoto?.viewpointId || null,
          request.user.id,
          deviceTime,
          gps,
          primaryPhoto?.accuracyMeters || null,
          input.stage || null,
          input.quantities ? JSON.stringify(input.quantities) : null,
          input.progress,
          input.expenditure || null,
          input.workDone || null,
          input.bottleneck || null,
          input.nextAction || null,
          input.noChangeReason || null,
          gpsDistance,
          gpsFlag,
          input.status,
          input.haltedReason || (statusIs(input.status, 'Halted') ? input.bottleneck : null) || null,
          input.actionOwnerId || null,
          supersedesUuid,
          submittedContentHash,
          week.startDate,
          week.endDate,
          input.timeZone,
          JSON.stringify(reviewFlags),
          JSON.stringify(input.photoUuids),
          input.nextVisitDate || null,
        ],
      );

      if (!inserted.rowCount) {
        const existing = await result.query(
          `SELECT id::text AS id, submitted_by::text AS "submittedBy",
                  work_id::text AS "workId", content_hash AS "contentHash",
                  status, created_at AS "createdAt",
                  review_flags AS "reviewFlags",
                  week_start::text AS "weekStart", week_end::text AS "weekEnd"
           FROM field_reports
           WHERE client_report_uuid = $1`,
          [input.client_report_uuid],
        );
        if (
          !existing.rowCount
          || existing.rows[0].submittedBy !== request.user.id
          || existing.rows[0].workId !== String(input.workId)
          || existing.rows[0].contentHash !== submittedContentHash
        ) {
          throw new HttpError(409, 'Client report UUID was already used with different content or by another user');
        }
        created = {
          id: existing.rows[0].id,
          clientReportUuid: input.client_report_uuid,
          workId: existing.rows[0].workId,
          status: 'Reported, awaiting review',
          createdAt: existing.rows[0].createdAt,
          reviewFlags: existing.rows[0].reviewFlags,
          weekStart: existing.rows[0].weekStart,
          weekEnd: existing.rows[0].weekEnd,
        };
        statusCode = 200;
      } else {
        const row = inserted.rows[0];
        if (input.photoUuids.length) {
          await result.query(
            `UPDATE field_photos
             SET report_uuid = $1
             WHERE client_photo_uuid = ANY($2::uuid[])
               AND submitted_by = $3`,
            [input.client_report_uuid, input.photoUuids, request.user.id],
          );
          await result.query(
            `INSERT INTO field_photo_jobs (photo_id)
             SELECT id
             FROM field_photos
             WHERE client_photo_uuid = ANY($1::uuid[])
               AND submitted_by = $2
             ON CONFLICT (photo_id) DO NOTHING`,
            [input.photoUuids, request.user.id],
          );
        }
        await writeAudit(result, {
          actorUserId: request.user.id,
          entityType: 'field_report',
          entityId: row.id,
          action: 'FIELD_REPORT_SUBMITTED',
          newValues: {
            client_report_uuid: input.client_report_uuid,
            workId: input.workId,
            photoUuids: input.photoUuids,
            reviewFlags,
          },
        });
        await result.query(
          `SELECT pg_notify('asr_field_events', $1)`,
          [JSON.stringify({
            eventType: 'field_report.created',
            workId: String(input.workId),
            reportUuid: input.client_report_uuid,
            status: 'submitted',
          })],
        );
        created = {
          ...row,
          status: 'Reported, awaiting review',
          reviewFlags,
          weekStart: week.startDate,
          weekEnd: week.endDate,
        };
      }
      }
      await result.query('COMMIT');
      started = false;
    } catch (error) {
      if (started) await result.query('ROLLBACK');
      throw error;
    } finally {
      result.release();
    }
    response.status(statusCode).json({ data: created });
  } catch (error) {
    next(error);
  }
});

function fieldValue(fields, ...names) {
  for (const name of names) {
    const value = fields[name];
    if (Array.isArray(value)) return value.length === 1 ? value[0] : null;
    if (value !== undefined) return value;
  }
  return undefined;
}

function optionalNumber(value, name, { min = -Infinity, max = Infinity } = {}) {
  if (value === undefined || value === null || value === '') return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new HttpError(400, `${name} must be a valid number`);
  }
  return parsed;
}

function parsePhotoFields(fields) {
  const allowedFields = new Set([
    'client_photo_uuid', 'clientPhotoUuid',
    'client_report_uuid', 'clientReportUuid',
    'work_id', 'workId', 'viewpoint', 'viewpoint_id', 'viewpointId',
    'device_time', 'deviceTime', 'time_zone', 'timeZone',
    'latitude', 'longitude', 'accuracy', 'fix_time', 'fixTime',
    'mock_flag', 'mockFlag', 'heading', 'sha256', 'app_version', 'appVersion',
  ]);
  const unknownFields = Object.keys(fields).filter((name) => !allowedFields.has(name));
  if (unknownFields.length) {
    throw new HttpError(400, `Unknown multipart field(s): ${unknownFields.join(', ')}`);
  }
  const raw = {
    client_photo_uuid: fieldValue(fields, 'client_photo_uuid', 'clientPhotoUuid'),
    client_report_uuid: fieldValue(fields, 'client_report_uuid', 'clientReportUuid'),
    workId: fieldValue(fields, 'work_id', 'workId'),
    viewpointId: fieldValue(fields, 'viewpoint', 'viewpoint_id', 'viewpointId'),
    deviceTime: fieldValue(fields, 'device_time', 'deviceTime'),
    timeZone: fieldValue(fields, 'time_zone', 'timeZone'),
    latitude: fieldValue(fields, 'latitude'),
    longitude: fieldValue(fields, 'longitude'),
    accuracy: fieldValue(fields, 'accuracy'),
    fixTime: fieldValue(fields, 'fix_time', 'fixTime'),
    mockFlag: fieldValue(fields, 'mock_flag', 'mockFlag'),
    heading: fieldValue(fields, 'heading'),
    sha256: fieldValue(fields, 'sha256'),
    appVersion: fieldValue(fields, 'app_version', 'appVersion'),
  };
  const schema = z.object({
    client_photo_uuid: uuidSchema,
    client_report_uuid: uuidSchema,
    workId: positiveId,
    viewpointId: positiveId,
    deviceTime: z.string().min(1),
    timeZone: z.string().trim().min(1).max(100),
    sha256: z.string().regex(/^[a-f0-9]{64}$/i),
    appVersion: z.string().trim().min(1).max(100),
    mockFlag: z.enum(['true', 'false', '1', '0']),
  });
  try {
    const parsed = schema.parse(raw);
    const latitude = optionalNumber(raw.latitude, 'latitude', { min: -90, max: 90 });
    const longitude = optionalNumber(raw.longitude, 'longitude', { min: -180, max: 180 });
    const accuracy = optionalNumber(raw.accuracy, 'accuracy', { min: 0 });
    const heading = optionalNumber(raw.heading, 'heading', { min: 0, max: 360 });
    if ((latitude === undefined) !== (longitude === undefined)) {
      throw new HttpError(400, 'latitude and longitude must be provided together');
    }
    if (latitude !== undefined && accuracy === undefined) {
      throw new HttpError(400, 'accuracy is required when GPS coordinates are provided');
    }
    let deviceTime;
    let fixTime = null;
    try {
      new Intl.DateTimeFormat('en', { timeZone: parsed.timeZone });
      deviceTime = parseDeviceTimestamp(parsed.deviceTime, parsed.timeZone);
      if (raw.fixTime) fixTime = parseDeviceTimestamp(raw.fixTime, parsed.timeZone);
    } catch (error) {
      throw new HttpError(400, `Invalid time zone: ${error.message}`);
    }
    if (!deviceTime) throw new HttpError(400, 'device_time must be a valid ISO timestamp');
    if (raw.fixTime && !fixTime) throw new HttpError(400, 'fix_time must be a valid ISO timestamp');
    return {
      ...parsed,
      workId: Number(parsed.workId),
      viewpointId: Number(parsed.viewpointId),
      sha256: parsed.sha256.toLowerCase(),
      deviceTime,
      fixTime,
      timeZone: parsed.timeZone,
      latitude,
      longitude,
      accuracy,
      heading,
      mockFlag: parsed.mockFlag === 'true' || parsed.mockFlag === '1',
    };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error instanceof z.ZodError) {
      throw new HttpError(400, error.issues[0]
        ? `${error.issues[0].path.join('.') || 'input'}: ${error.issues[0].message}`
        : 'Invalid photo metadata');
    }
    throw error;
  }
}

function sniffImageType(buffer) {
  if (
    buffer.length >= 3
    && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  ) return 'image/jpeg';
  if (
    buffer.length >= 8
    && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) return 'image/png';
  if (
    buffer.length >= 12
    && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP'
  ) return 'image/webp';
  return null;
}

function parseMultipart(request) {
  return new Promise((resolve, reject) => {
    const form = formidable({
      maxFileSize: MAX_PHOTO_BYTES,
      maxTotalFileSize: MAX_PHOTO_BYTES,
      maxFiles: 1,
      maxFields: 30,
      maxFieldsSize: 64 * 1024,
      multiples: false,
    });
    form.parse(request, (error, fields, files) => {
      if (error) {
        reject(error.httpCode === 413
          ? new HttpError(413, 'Photo exceeds the 25 MiB upload limit')
          : new HttpError(400, `Invalid multipart photo upload: ${error.message}`));
        return;
      }
      const fileList = Object.values(files).flat();
      if (fileList.length !== 1) {
        reject(new HttpError(400, 'Exactly one photo file is required'));
        return;
      }
      resolve({ fields, file: fileList[0] });
    });
  });
}

function isObjectMissing(error) {
  return error?.name === 'NotFound'
    || error?.name === 'NoSuchKey'
    || error?.$metadata?.httpStatusCode === 404;
}

function isObjectPrecondition(error) {
  return error?.name === 'PreconditionFailed'
    || error?.$metadata?.httpStatusCode === 412;
}

async function ensurePrivateObject(storage, objectKey, buffer, mediaType, sha256, uuid) {
  const client = storageClient();
  try {
    const existing = await client.send(new HeadObjectCommand({
      Bucket: storage.bucket,
      Key: objectKey,
    }));
    if (
      existing.Metadata?.sha256 !== sha256
      || existing.Metadata?.['client-photo-uuid'] !== uuid
      || Number(existing.ContentLength) !== buffer.length
    ) {
      throw new HttpError(409, 'A different object already uses this photo UUID');
    }
    return;
  } catch (error) {
    if (!isObjectMissing(error)) throw error;
  }
  try {
    await client.send(new PutObjectCommand({
      Bucket: storage.bucket,
      Key: objectKey,
      Body: buffer,
      ContentType: mediaType,
      Metadata: { sha256, 'client-photo-uuid': uuid },
      IfNoneMatch: '*',
    }));
  } catch (error) {
    if (!isObjectPrecondition(error)) throw error;
    const existing = await client.send(new HeadObjectCommand({
      Bucket: storage.bucket,
      Key: objectKey,
    }));
    if (
      existing.Metadata?.sha256 !== sha256
      || existing.Metadata?.['client-photo-uuid'] !== uuid
      || Number(existing.ContentLength) !== buffer.length
    ) {
      throw new HttpError(409, 'A different object already uses this photo UUID');
    }
  }
}

router.post('/field/photos', requireRole('EA', 'FIELD_OFFICER'), async (request, response, next) => {
  const serverReceivedAt = new Date();
  let parsed;
  try {
    parsed = await parseMultipart(request);
  } catch (error) {
    next(error);
    return;
  }

  let buffer;
  try {
    buffer = await fs.readFile(parsed.file.filepath);
    if (buffer.length < 1 || buffer.length > MAX_PHOTO_BYTES) {
      throw new HttpError(400, 'Photo body must contain 1 to 25 MiB');
    }
    const mediaType = sniffImageType(buffer);
    if (!mediaType) throw new HttpError(415, 'Photo bytes are not a supported JPEG, PNG, or WebP image');
    const input = parsePhotoFields(parsed.fields);
    await fieldAssignmentState(
      pool,
      request.user.id,
      input.workId,
      input.deviceTime,
    );
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    if (sha256 !== input.sha256) {
      throw new HttpError(422, 'Photo SHA-256 does not match the uploaded bytes; retry the upload');
    }
    const photoContentHash = contentHash({
      clientPhotoUuid: input.client_photo_uuid,
      clientReportUuid: input.client_report_uuid,
      workId: input.workId,
      viewpointId: input.viewpointId,
      deviceTime: input.deviceTime.toISOString(),
      timeZone: input.timeZone,
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      accuracy: input.accuracy ?? null,
      fixTime: input.fixTime?.toISOString() ?? null,
      mockFlag: input.mockFlag,
      heading: input.heading ?? null,
      sha256,
      appVersion: input.appVersion,
      size: buffer.length,
    });
    const storage = getStorageConfig();
    const objectKey = `field/${input.workId}/${input.client_photo_uuid}`;
    const dbClient = await pool.connect();
    let started = false;
    let photo;
    let statusCode = 201;
    try {
      await dbClient.query('BEGIN');
      started = true;
      await dbClient.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [input.client_report_uuid.toLowerCase()],
      );
      await dbClient.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [input.client_photo_uuid],
      );
      const assignment = await fieldAssignmentState(
        dbClient,
        request.user.id,
        input.workId,
        input.deviceTime,
      );
      const existing = await dbClient.query(
        `SELECT fp.id::text AS id,
                fp.client_photo_uuid::text AS "clientPhotoUuid",
                fp.report_uuid::text AS "clientReportUuid",
                fp.sha256,
                fp.content_hash AS "contentHash",
                fp.server_received_at AS "serverReceivedAt",
                fp.created_at AS "createdAt"
         FROM field_photos fp
         WHERE fp.client_photo_uuid = $1
         FOR KEY SHARE`,
        [input.client_photo_uuid],
      );
      if (existing.rowCount) {
        const row = existing.rows[0];
        if (
          row.contentHash !== photoContentHash
          || row.sha256.trim() !== sha256
          || row.clientReportUuid !== input.client_report_uuid
          || (await dbClient.query(
            'SELECT submitted_by::text AS user_id FROM field_photos WHERE id = $1',
            [row.id],
          )).rows[0].user_id !== request.user.id
        ) {
          throw new HttpError(409, 'Client photo UUID was already used with different content or by another user');
        }
        photo = row;
        statusCode = 200;
      } else {
        const reportAlreadySaved = await dbClient.query(
          `SELECT 1
           FROM field_reports
           WHERE client_report_uuid = $1
           FOR KEY SHARE`,
          [input.client_report_uuid],
        );
        if (reportAlreadySaved.rowCount) {
          throw new HttpError(409, 'Photos must be uploaded before the report is submitted');
        }
        const viewpoint = await dbClient.query(
          `SELECT id
           FROM fixed_viewpoints
           WHERE id = $1 AND work_id = $2 AND active_to IS NULL
           FOR KEY SHARE`,
          [input.viewpointId, input.workId],
        );
        if (!viewpoint.rowCount) throw new HttpError(404, 'Fixed viewpoint not found');
        const location = input.latitude === undefined
          ? null
          : `SRID=4326;POINT(${input.longitude} ${input.latitude})`;
        const gps = await gpsAssessment(
          dbClient,
          input.viewpointId,
          location,
          input.accuracy,
          (await loadFieldSettings(dbClient)).gpsDistanceLimitMeters,
        );
        await dbClient.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
          [`photo-sha256:${sha256}`],
        );
        const reviewFlags = timeReviewFlags(input.deviceTime, serverReceivedAt, assignment);
        if (
          input.fixTime
          && Math.abs(input.fixTime.getTime() - input.deviceTime.getTime()) > CLOCK_DRIFT_LIMIT_MS
        ) reviewFlags.push('gps_fix_time_difference');
        if (input.fixTime && input.fixTime.getTime() > serverReceivedAt.getTime()) {
          reviewFlags.push('future_gps_fix_time');
        }
        if (input.mockFlag) reviewFlags.push('mock_location');
        if (gps.flag === 'mismatch') reviewFlags.push('gps_mismatch');
        if (gps.flag === 'uncertain') reviewFlags.push('gps_uncertain');
        await ensurePrivateObject(storage, objectKey, buffer, mediaType, sha256, input.client_photo_uuid);
        const file = await dbClient.query(
          `INSERT INTO work_files
             (work_id, object_key, original_filename, media_type, size_bytes, category, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, 'PHOTO', $6)
           RETURNING id::text AS id`,
          [
            input.workId,
            objectKey,
            typeof parsed.file.originalFilename === 'string'
              ? parsed.file.originalFilename.slice(0, 255)
              : 'field-photo',
            mediaType,
            buffer.length,
            request.user.id,
          ],
        );
        const inserted = await dbClient.query(
          `INSERT INTO field_photos
             (phone_photo_uuid, client_photo_uuid, report_uuid, work_id, viewpoint_id,
              work_file_id, submitted_by, sha256, captured_device_time,
              server_received_at, device_time_zone, gps_fix_time, gps_accuracy_meters, mock_flag,
              heading_degrees, app_version, gps, gps_distance_meters,
              gps_flag, review_flags, content_hash)
           VALUES (
             $1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
             $13, $14, $15,
             CASE WHEN $16::text IS NULL THEN NULL ELSE ST_GeomFromEWKT($16) END,
             $17, $18, $19::jsonb, $20
           )
           RETURNING id::text AS id,
                     client_photo_uuid::text AS "clientPhotoUuid",
                     report_uuid::text AS "clientReportUuid",
                     sha256,
                     server_received_at AS "serverReceivedAt",
                     created_at AS "createdAt"`,
          [
            input.client_photo_uuid,
            input.client_report_uuid,
            input.workId,
            input.viewpointId,
            file.rows[0].id,
            request.user.id,
            sha256,
            input.deviceTime,
            serverReceivedAt,
            input.timeZone,
            input.fixTime,
            input.accuracy ?? null,
            input.mockFlag,
            input.heading ?? null,
            input.appVersion,
            location,
            gps.distanceMeters,
            gps.flag,
            JSON.stringify(reviewFlags),
            photoContentHash,
          ],
        );
        photo = inserted.rows[0];
        await dbClient.query(
          'INSERT INTO field_photo_jobs (photo_id) VALUES ($1)',
          [photo.id],
        );
        await writeAudit(dbClient, {
          actorUserId: request.user.id,
          entityType: 'field_photo',
          entityId: photo.id,
          action: 'FIELD_PHOTO_UPLOADED',
          newValues: {
            workId: input.workId,
            viewpointId: input.viewpointId,
            reportUuid: input.client_report_uuid,
            photoUuid: input.client_photo_uuid,
            sha256,
            gpsFlag: gps.flag,
            reviewFlags,
          },
        });
      }
      await dbClient.query('COMMIT');
      started = false;
    } catch (error) {
      if (started) await dbClient.query('ROLLBACK');
      throw error;
    } finally {
      dbClient.release();
    }
    response.status(statusCode).json({ data: photo });
  } catch (error) {
    next(error);
  } finally {
    if (parsed?.file?.filepath) {
      try {
        await fs.unlink(parsed.file.filepath);
      } catch (error) {
        if (error.code !== 'ENOENT') next(error);
      }
    }
  }
});

module.exports = router;
module.exports.loadFieldSettings = loadFieldSettings;
