const { createHash, randomUUID } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const express = require('express');
const {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const pool = require('../db/pool');
const { getConfig, getStorageConfig } = require('../config');
const { HttpError } = require('../errors');
const { authenticate, requireRole } = require('../middleware/authenticate');
const { assertWorkAccess } = require('../auth/work-access');
const { scopeFor } = require('../auth/scope-for');
const { storageClient } = require('../storage/private-storage');
const { writeAudit } = require('../audit');

const router = express.Router();
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

function uuid(value, label) {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new HttpError(400, `${label} must be a UUID`);
  }
  return value.toLowerCase();
}

function optionalText(value, label, maxLength = 4000) {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string' || value.length > maxLength) {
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

function optionalDecimal(value, label, min, max) {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string' || !/^(?:0|[1-9]\\d*)(?:\\.\\d{1,2})?$/.test(value)) {
    throw new HttpError(400, `${label} must be a decimal string with at most 2 decimals`);
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new HttpError(400, `${label} is outside the allowed range`);
  }
  return value;
}

function timestamp(value, label) {
  if (typeof value !== 'string') {
    throw new HttpError(400, `${label} must be an ISO timestamp`);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new HttpError(400, `${label} must be a valid ISO timestamp`);
  }
  return date.toISOString();
}

function coordinates(value, label) {
  if (
    !value
    || !Array.isArray(value.coordinates)
    || value.coordinates.length !== 2
  ) {
    throw new HttpError(400, `${label} must be a GeoJSON Point`);
  }
  const [longitude, latitude] = value.coordinates;
  if (
    !Number.isFinite(longitude)
    || !Number.isFinite(latitude)
    || longitude < -180
    || longitude > 180
    || latitude < -90
    || latitude > 90
  ) {
    throw new HttpError(400, `${label} coordinates are outside WGS84 bounds`);
  }
  return `SRID=4326;POINT(${longitude} ${latitude})`;
}

function matchesFileSignature(buffer, mediaType) {
  if (mediaType === 'image/jpeg') {
    return buffer.length >= 3
      && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mediaType === 'image/png') {
    return buffer.length >= 8
      && buffer.subarray(0, 8).equals(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      );
  }
  if (mediaType === 'image/webp') {
    return buffer.length >= 12
      && buffer.toString('ascii', 0, 4) === 'RIFF'
      && buffer.toString('ascii', 8, 12) === 'WEBP';
  }
  return false;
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

async function notifyRealtime(client, eventType, workId, payload = {}) {
  await client.query(
    `SELECT pg_notify('asr_field_events', $1)`,
    [JSON.stringify({ eventType, workId: String(workId), ...payload })],
  );
}

function reportingWeekBounds() {
  const config = getConfig();
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: config.reportingWeekTimezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const zonedDate = new Date(
    Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      config.reportingWeekStartHour,
    ),
  );
  const weekdayMap = { Sun: 7, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const isoWeekday = weekdayMap[values.weekday];
  const offset = (isoWeekday - config.reportingWeekStartDay + 7) % 7;
  zonedDate.setUTCDate(zonedDate.getUTCDate() - offset);
  return {
    start: zonedDate,
    end: new Date(zonedDate.getTime() + 7 * 24 * 60 * 60 * 1000),
  };
}

router.use(authenticate);

router.get('/works', async (request, response, next) => {
  try {
    const scope = scopeFor(request.user);
    const result = await pool.query(
      `SELECT w.id::text AS id, COALESCE(w.work_number, 'Not recorded') AS "workNumber",
              COALESCE(w.name, 'Not recorded') AS name,
              COALESCE(w.source_status, 'Not recorded') AS status,
              w.updated_at AS "updatedAt"
       FROM works w
       WHERE ${scope.sql}
       ORDER BY w.id`,
      scope.values,
    );
    response.json({ data: result.rows });
  } catch (error) {
    next(error);
  }
});

router.post('/viewpoints', requireRole('ADMIN'), async (request, response, next) => {
  let workId;
  let name;
  let description;
  let locationSql;
  let buildingSql = null;
  let roadSql = null;
  let compass;
  try {
    const body = request.body || {};
    workId = positiveId(body.workId, 'workId');
    name = optionalText(body.name, 'name', 300);
    description = optionalText(body.description, 'description');
    if (!body.location) {
      throw new HttpError(400, 'location is required');
    }
    locationSql = coordinates(body.location, 'location');
    if (body.buildingPoint) {
      buildingSql = coordinates(body.buildingPoint, 'buildingPoint');
    }
    if (body.roadLine) {
      if (body.roadLine.type !== 'LineString' || !Array.isArray(body.roadLine.coordinates)) {
        throw new HttpError(400, 'roadLine must be a GeoJSON LineString');
      }
      const coordinatesArray = body.roadLine.coordinates;
      if (coordinatesArray.length < 2) {
        throw new HttpError(400, 'roadLine must contain at least two coordinates');
      }
      for (const coordinate of coordinatesArray) {
        if (
          !Array.isArray(coordinate)
          || coordinate.length !== 2
          || !Number.isFinite(coordinate[0])
          || !Number.isFinite(coordinate[1])
          || coordinate[0] < -180
          || coordinate[0] > 180
          || coordinate[1] < -90
          || coordinate[1] > 90
        ) {
          throw new HttpError(400, 'roadLine contains invalid WGS84 coordinates');
        }
      }
      const text = coordinatesArray.map((item) => `${item[0]} ${item[1]}`).join(', ');
      roadSql = `SRID=4326;LINESTRING(${text})`;
    }
    compass = body.compassDegrees === undefined || body.compassDegrees === null
      ? null
      : Number(body.compassDegrees);
    if (
      compass !== null
      && (!Number.isFinite(compass) || compass < 0 || compass >= 360)
    ) {
      throw new HttpError(400, 'compassDegrees must be from 0 to 359.99');
    }
  } catch (error) {
    next(error);
    return;
  }

  try {
    const result = await inTransaction(async (client) => {
      const work = await client.query('SELECT id FROM works WHERE id = $1', [workId]);
      if (!work.rowCount) {
        throw new HttpError(404, 'Work not found');
      }
      const inserted = await client.query(
        `INSERT INTO fixed_viewpoints
           (work_id, name, description, location, building_point, road_line,
            compass_degrees, created_by)
         VALUES (
           $1, $2, $3,
           ST_GeomFromEWKT($4),
           CASE WHEN $5::text IS NULL THEN NULL ELSE ST_GeomFromEWKT($5) END,
           CASE WHEN $6::text IS NULL THEN NULL ELSE ST_GeomFromEWKT($6) END,
           $7, $8
         )
         RETURNING id::text AS id, name, description, created_at AS "createdAt"`,
        [
          workId,
          name,
          description,
          locationSql,
          buildingSql,
          roadSql,
          compass,
          request.user.id,
        ],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'fixed_viewpoint',
        entityId: inserted.rows[0].id,
        action: 'VIEWPOINT_CREATED',
        newValues: { workId, name, description, location: request.body.location },
      });
      return inserted.rows[0];
    });
    response.status(201).json({ data: result });
  } catch (error) {
    next(error);
  }
});

router.get('/works/:workId/viewpoints', async (request, response, next) => {
  let workId;
  try {
    workId = positiveId(request.params.workId, 'workId');
    await assertWorkAccess(pool, request.user, workId);
  } catch (error) {
    next(error);
    return;
  }

  try {
    const viewpoints = await pool.query(
      `SELECT id::text AS id, name,
              COALESCE(description, 'Not recorded') AS description,
              ST_AsGeoJSON(location)::json AS location,
              CASE WHEN building_point IS NULL THEN NULL
                   ELSE ST_AsGeoJSON(building_point)::json END AS "buildingPoint",
              CASE WHEN road_line IS NULL THEN NULL
                   ELSE ST_AsGeoJSON(road_line)::json END AS "roadLine",
              compass_degrees::text AS "compassDegrees",
              active_from AS "activeFrom", active_to AS "activeTo"
       FROM fixed_viewpoints
       WHERE work_id = $1
         AND active_to IS NULL
       ORDER BY id`,
      [workId],
    );
    const bounds = reportingWeekBounds();
    const previousWeekStart = new Date(bounds.start.getTime() - 7 * 24 * 60 * 60 * 1000);
    const data = [];
    for (const viewpoint of viewpoints.rows) {
      const photo = await pool.query(
        `SELECT fp.id::text AS id, wf.object_key,
                wf.original_filename AS "originalFilename",
                wf.media_type AS "mediaType",
                fp.created_at AS "capturedAt"
         FROM field_photos fp
         JOIN work_files wf ON wf.id = fp.work_file_id
         WHERE fp.work_id = $1
           AND fp.viewpoint_id = $2
           AND fp.status IN ('ready', 'review_duplicate')
           AND fp.created_at >= $3
           AND fp.created_at < $4
         ORDER BY fp.created_at DESC
         LIMIT 1`,
        [workId, viewpoint.id, previousWeekStart, bounds.start],
      );
      let lastWeekPhoto = null;
      if (photo.rowCount) {
        const config = getStorageConfig();
        const signedUrl = await getSignedUrl(
          storageClient(),
          new GetObjectCommand({
            Bucket: config.bucket,
            Key: photo.rows[0].object_key,
            ResponseContentDisposition: `inline; filename*=UTF-8''${encodeURIComponent(photo.rows[0].originalFilename)}`,
          }),
          { expiresIn: 300 },
        );
        lastWeekPhoto = {
          id: photo.rows[0].id,
          url: signedUrl,
          expiresIn: 300,
          mediaType: photo.rows[0].mediaType,
        };
      }
      data.push({ ...viewpoint, lastWeekPhoto });
    }
    response.json({
      data,
      cache: {
        reportingWeek: {
          start: bounds.start.toISOString(),
          end: bounds.end.toISOString(),
        },
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/works/:workId/reports', async (request, response, next) => {
  let workId;
  let report;
  try {
    workId = positiveId(request.params.workId, 'workId');
    const body = request.body || {};
    report = {
      reportUuid: uuid(body.reportUuid, 'reportUuid'),
      supersedesReportUuid: body.supersedesReportUuid
        ? uuid(body.supersedesReportUuid, 'supersedesReportUuid')
        : null,
      viewpointId: positiveId(body.viewpointId, 'viewpointId'),
      deviceTime: timestamp(body.deviceTime, 'deviceTime'),
      latitude: body.gps && body.gps.latitude,
      longitude: body.gps && body.gps.longitude,
      gpsAccuracy: optionalDecimal(
        body.gpsAccuracyMeters === undefined ? null : String(body.gpsAccuracyMeters),
        'gpsAccuracyMeters',
        0,
        100000,
      ),
      compass: body.compassDegrees === undefined || body.compassDegrees === null
        ? null
        : Number(body.compassDegrees),
      stage: optionalText(body.stage, 'stage', 200),
      quantities: body.quantities === undefined ? null : body.quantities,
      progress: optionalDecimal(
        body.progressPercent === undefined ? null : String(body.progressPercent),
        'progressPercent',
        0,
        100,
      ),
      expenditure: optionalDecimal(
        body.expenditure === undefined ? null : String(body.expenditure),
        'expenditure',
        0,
        99999999999999.99,
      ),
      workDone: optionalText(body.workDone, 'workDone'),
      bottleneck: optionalText(body.bottleneck, 'bottleneck'),
      nextAction: optionalText(body.nextAction, 'nextAction'),
      noChangeReason: optionalText(body.noChangeReason, 'noChangeReason'),
    };
    if (
      report.quantities !== null
      && (typeof report.quantities !== 'object' || Array.isArray(report.quantities))
    ) {
      throw new HttpError(400, 'quantities must be a JSON object');
    }
    if (
      report.compass !== null
      && (!Number.isFinite(report.compass) || report.compass < 0 || report.compass >= 360)
    ) {
      throw new HttpError(400, 'compassDegrees must be from 0 to 359.99');
    }
    await assertWorkAccess(pool, request.user, workId, { write: true });
  } catch (error) {
    next(error);
    return;
  }

  try {
    const created = await inTransaction(async (client) => {
      const viewpoint = await client.query(
        `SELECT id, location, building_point, road_line
         FROM fixed_viewpoints
         WHERE id = $1 AND work_id = $2
           AND active_to IS NULL
         FOR KEY SHARE`,
        [report.viewpointId, workId],
      );
      if (!viewpoint.rowCount) {
        throw new HttpError(404, 'Fixed viewpoint not found');
      }

      let gps = null;
      let gpsFlag = 'unknown';
      let gpsDistance = null;
      if (report.latitude !== undefined && report.longitude !== undefined) {
        if (
          !Number.isFinite(report.latitude)
          || !Number.isFinite(report.longitude)
          || report.latitude < -90
          || report.latitude > 90
          || report.longitude < -180
          || report.longitude > 180
        ) {
          throw new HttpError(400, 'gps latitude or longitude is invalid');
        }
        gps = `SRID=4326;POINT(${report.longitude} ${report.latitude})`;
      }

      const config = getConfig();
      if (gps) {
        if (!report.gpsAccuracy || Number(report.gpsAccuracy) > config.gpsPoorAccuracyMeters) {
          gpsFlag = 'poor_accuracy';
        }
        const target = viewpoint.rows[0].building_point
          ? 'building_point'
          : viewpoint.rows[0].road_line
            ? 'road_line'
            : null;
        if (!target) {
          gpsFlag = 'no_fixed_point';
        } else {
          const targetSql = target === 'building_point'
            ? `fv.building_point`
            : `ST_ClosestPoint(fv.road_line, ST_GeomFromEWKT($2))`;
          const distance = await client.query(
            `SELECT ST_Distance(
               ST_Transform(ST_GeomFromEWKT($2), 3857),
               ST_Transform(${targetSql}, 3857)
             )::double precision AS meters
             FROM fixed_viewpoints fv
             WHERE fv.id = $1`,
            [
              report.viewpointId,
              gps,
            ],
          );
          gpsDistance = Number(distance.rows[0].meters).toFixed(2);
          if (gpsFlag !== 'poor_accuracy') {
            gpsFlag = Number(gpsDistance) <= config.viewpointDistanceMeters
              ? 'within_distance'
              : 'out_of_range';
          }
        }
      }

      const existing = await client.query(
        `SELECT id::text AS id, work_id::text AS "workId",
                report_uuid::text AS "reportUuid",
                created_at AS "createdAt"
         FROM field_reports
         WHERE report_uuid = $1`,
        [report.reportUuid],
      );
      if (existing.rowCount) {
        if (existing.rows[0].workId !== String(workId)) {
          throw new HttpError(409, 'Report UUID already belongs to another work');
        }
        return existing.rows[0];
      }

      if (report.supersedesReportUuid) {
        const superseded = await client.query(
          `SELECT id
           FROM field_reports
           WHERE report_uuid = $1
            AND work_id = $2
            AND status = 'returned'
           FOR KEY SHARE`,
          [report.supersedesReportUuid, workId],
        );
        if (!superseded.rowCount) {
          throw new HttpError(409, 'supersedesReportUuid must reference a returned report for this work');
        }
      }

      const result = await client.query(
        `INSERT INTO field_reports
           (report_uuid, work_id, viewpoint_id, submitted_by, device_time,
            gps, gps_accuracy_meters, compass_degrees, stage, quantities,
            progress_percent, expenditure, work_done, bottleneck, next_action,
           no_change_reason, gps_distance_meters, gps_flag,
           supersedes_report_uuid)
         VALUES (
           $1, $2, $3, $4, $5,
           CASE WHEN $6::text IS NULL THEN NULL ELSE ST_GeomFromEWKT($6) END,
           $7, $8, $9, $10::jsonb,
           $11, $12, $13, $14, $15, $16, $17, $18, $19
         )
         RETURNING id::text AS id, report_uuid::text AS "reportUuid",
                   gps_flag AS "gpsFlag", gps_distance_meters::text AS "gpsDistanceMeters",
                   created_at AS "createdAt"`,
        [
          report.reportUuid,
          workId,
          report.viewpointId,
          request.user.id,
          report.deviceTime,
          gps,
          report.gpsAccuracy,
          report.compass,
          report.stage,
          report.quantities ? JSON.stringify(report.quantities) : null,
          report.progress,
          report.expenditure,
          report.workDone,
          report.bottleneck,
          report.nextAction,
          report.noChangeReason,
          gpsDistance,
          gpsFlag,
          report.supersedesReportUuid,
        ],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'field_report',
        entityId: result.rows[0].id,
        action: 'FIELD_REPORT_SUBMITTED',
        newValues: {
          reportUuid: report.reportUuid,
          workId,
          viewpointId: report.viewpointId,
          deviceTime: report.deviceTime,
          gpsFlag,
        },
      });
      await notifyRealtime(client, 'field_report.created', workId, {
        reportUuid: report.reportUuid,
        status: 'submitted',
        supersedesReportUuid: report.supersedesReportUuid,
      });
      await client.query(
        `UPDATE field_photos
         SET report_uuid = $1
         WHERE report_uuid = $1 AND work_id = $2 AND viewpoint_id = $3`,
        [report.reportUuid, workId, report.viewpointId],
      );
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

router.put(
  '/works/:workId/viewpoints/:viewpointId/photos',
  async (request, _response, next) => {
    try {
      request.fieldWorkId = positiveId(request.params.workId, 'workId');
      request.fieldViewpointId = positiveId(request.params.viewpointId, 'viewpointId');
      await assertWorkAccess(pool, request.user, request.fieldWorkId, { write: true });
      next();
    } catch (error) {
      next(error);
    }
  },
  express.raw({ type: () => true, limit: MAX_FILE_BYTES }),
  async (request, response, next) => {
    let reportUuid;
    let phonePhotoUuid;
    let capturedAt = null;
    const mediaType = (request.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const filename = request.get('x-file-name');
    try {
      reportUuid = uuid(request.get('x-report-uuid'), 'X-Report-UUID');
      phonePhotoUuid = uuid(request.get('x-phone-photo-uuid'), 'X-Phone-Photo-UUID');
      if (!MIME_TYPES.has(mediaType)) {
        throw new HttpError(415, 'Only JPEG, PNG, and WebP photos are accepted');
      }
      if (
        typeof filename !== 'string'
        || !filename.trim()
        || filename.length > 255
        || /[\\r\\n\\0]/.test(filename)
      ) {
        throw new HttpError(400, 'X-File-Name must contain 1 to 255 safe characters');
      }
      if (!Buffer.isBuffer(request.body) || request.body.length < 1 || request.body.length > MAX_FILE_BYTES) {
        throw new HttpError(400, 'Photo body must contain 1 to 25 MiB');
      }
      if (!matchesFileSignature(request.body, mediaType)) {
        throw new HttpError(415, 'Photo content does not match its declared media type');
      }
      const capturedHeader = request.get('x-captured-at');
      if (capturedHeader) {
        capturedAt = timestamp(capturedHeader, 'X-Captured-At');
      }
    } catch (error) {
      next(error);
      return;
    }

    const sha256 = createHash('sha256').update(request.body).digest('hex');
    const objectKey = `field/${request.fieldWorkId}/${randomUUID()}`;
    let uploaded = false;
    try {
      const result = await inTransaction(async (client) => {
        const viewpoint = await client.query(
          `SELECT id FROM fixed_viewpoints
           WHERE id = $1 AND work_id = $2 AND active_to IS NULL
           FOR KEY SHARE`,
          [request.fieldViewpointId, request.fieldWorkId],
        );
        if (!viewpoint.rowCount) {
          throw new HttpError(404, 'Fixed viewpoint not found');
        }

        const duplicate = await client.query(
          `SELECT id FROM field_photos
           WHERE sha256 = $1
           LIMIT 1`,
          [sha256],
        );
        if (duplicate.rowCount) {
          throw new HttpError(409, 'Identical photo was already uploaded');
        }

        const storage = storageClient();
        const { bucket } = getStorageConfig();
        await storage.send(new PutObjectCommand({
          Bucket: bucket,
          Key: objectKey,
          Body: request.body,
          ContentType: mediaType,
        }));
        uploaded = true;

        const file = await client.query(
          `INSERT INTO work_files
             (work_id, object_key, original_filename, media_type, size_bytes,
              category, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, 'PHOTO', $6)
           RETURNING id::text AS id`,
          [
            request.fieldWorkId,
            objectKey,
            filename.trim(),
            mediaType,
            request.body.length,
            request.user.id,
          ],
        );
        const photo = await client.query(
          `INSERT INTO field_photos
             (phone_photo_uuid, report_uuid, work_id, viewpoint_id, work_file_id,
              submitted_by, sha256, captured_device_time)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id::text AS id, phone_photo_uuid::text AS "phonePhotoUuid",
                     report_uuid::text AS "reportUuid", sha256,
                     created_at AS "createdAt"`,
          [
            phonePhotoUuid,
            reportUuid,
            request.fieldWorkId,
            request.fieldViewpointId,
            file.rows[0].id,
            request.user.id,
            sha256,
            capturedAt,
          ],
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
          newValues: {
            reportUuid,
            phonePhotoUuid,
            workId: request.fieldWorkId,
            viewpointId: request.fieldViewpointId,
            sha256,
          },
        });
        return photo.rows[0];
      });
      response.status(201).json({
        data: {
          ...result,
          accepted: true,
          status: 'queued',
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
          next(new AggregateError([error, cleanupError], 'Photo upload failed and cleanup failed'));
          return;
        }
      }
      if (error.code === '23505') {
        next(new HttpError(409, 'Phone photo UUID or uploaded image already exists'));
        return;
      }
      next(error);
    }
  },
);

router.post('/works/:workId/reports/:reportUuid/review', (_request, response) => {
  response.status(410).json({
    error: 'Use POST /api/v1/reviews/:reportId/decision for report decisions',
  });
});

router.post('/works/:workId/ai/:comparisonId/decision', requireRole('FIELD_OFFICER'), async (request, response, next) => {
  let workId;
  let comparisonId;
  try {
    workId = positiveId(request.params.workId, 'workId');
    comparisonId = positiveId(request.params.comparisonId, 'comparisonId');
    await assertWorkAccess(pool, request.user, workId, { write: true });
  } catch (error) {
    next(error);
    return;
  }

  const body = request.body || {};
  const engineerDecision = body.engineerDecision;
  if (!['confirmed', 'disputed', 'inspection_requested', 'quantity_corrected'].includes(engineerDecision)) {
    next(new HttpError(400, 'engineerDecision is invalid'));
    return;
  }
  let correctedProgress = null;
  if (engineerDecision === 'quantity_corrected') {
    correctedProgress = optionalDecimal(
      body.correctedProgressPercent === undefined
        ? null
        : String(body.correctedProgressPercent),
      'correctedProgressPercent',
      0,
      100,
    );
  }
  const comment = optionalText(body.comment, 'comment');

  try {
    const created = await inTransaction(async (client) => {
      const comparison = await client.query(
        `SELECT id FROM field_ai_comparisons
         WHERE id = $1 AND work_id = $2
         FOR KEY SHARE`,
        [comparisonId, workId],
      );
      if (!comparison.rowCount) {
        throw new HttpError(404, 'AI comparison not found');
      }
      const result = await client.query(
        `INSERT INTO field_ai_human_decisions
           (comparison_id, work_id, engineer_decision,
            corrected_progress_percent, comment, decided_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id::text AS id, created_at AS "createdAt"`,
        [
          comparisonId,
          workId,
          engineerDecision,
          correctedProgress,
          comment,
          request.user.id,
        ],
      );
      await writeAudit(client, {
        actorUserId: request.user.id,
        entityType: 'field_ai_comparison',
        entityId: comparisonId,
        action: 'ENGINEER_AI_DECISION',
        newValues: {
          workId,
          engineerDecision,
          correctedProgressPercent: correctedProgress,
          comment,
        },
      });
      return result.rows[0];
    });
    response.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
