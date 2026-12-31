const { randomUUID, createHash, randomBytes } = require('node:crypto');
const test = require('node:test');
const assert = require('node:assert/strict');

const testDatabaseUrl = process.env.FIELD_SYNC_TEST_DATABASE_URL;
if (testDatabaseUrl) {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.JWT_SECRET = randomBytes(48).toString('base64');
  process.env.S3_ENDPOINT = process.env.S3_ENDPOINT || 'http://127.0.0.1:9000';
  process.env.S3_REGION = process.env.S3_REGION || 'us-east-1';
  process.env.S3_BUCKET = process.env.S3_BUCKET || 'field-sync-test';
  process.env.S3_ACCESS_KEY_ID = process.env.S3_ACCESS_KEY_ID || 'test-access';
  process.env.S3_SECRET_ACCESS_KEY = process.env.S3_SECRET_ACCESS_KEY || 'test-secret';
}

test('field sync is idempotent, assignment-scoped, and geography-aware', {
  skip: !testDatabaseUrl && 'Set FIELD_SYNC_TEST_DATABASE_URL to an isolated migrated PostGIS database',
}, async () => {
  const app = require('../src/app');
  const pool = require('../src/db/pool');
  const { createAccessToken } = require('../src/auth/tokens');
  const { storageClient } = require('../src/storage/private-storage');
  const { HeadObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');

  const reporterEmail = `field-sync-${randomUUID()}@test.invalid`;
  const outsiderEmail = `field-sync-outsider-${randomUUID()}@test.invalid`;
  const workNumber = `FIELD-SYNC-${randomUUID()}`;
  const workIdOngoing = randomUUID();
  const photoId = randomUUID();
  const unauthorizedReportId = randomUUID();
  const unauthorizedPhotoId = randomUUID();
  const photoBytes = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
  const sha256 = createHash('sha256').update(photoBytes).digest('hex');
  const objectStore = new Map();
  const configKeys = ['reporting_week', 'field_sync'];
  const previousSettings = await pool.query(
    'SELECT key, value_json FROM app_config WHERE key = ANY($1::text[])',
    [configKeys],
  );
  const previousByKey = new Map(previousSettings.rows.map((row) => [row.key, row.value_json]));
  const users = await pool.query(
    `INSERT INTO users (email, full_name, password_hash, role_id)
     SELECT user_rows.email, user_rows.full_name, 'integration-test-hash', roles.id
     FROM (VALUES ($1::text, 'Field Sync Test'), ($2::text, 'Field Sync Outsider'))
       AS user_rows(email, full_name)
     JOIN roles ON roles.code = 'FIELD_OFFICER'
     RETURNING id::text AS id, email`,
    [reporterEmail, outsiderEmail],
  );
  const reporter = users.rows.find((row) => row.email === reporterEmail);
  const outsider = users.rows.find((row) => row.email === outsiderEmail);
  const work = await pool.query(
    `INSERT INTO works (work_number, name, source_status, created_by)
     VALUES ($1, 'Field sync integration work', 'Source status', $2)
     RETURNING id::text AS id`,
    [workNumber, reporter.id],
  );
  const workId = work.rows[0].id;
  const viewpoint = await pool.query(
    `INSERT INTO fixed_viewpoints
       (work_id, name, location, road_line, created_by)
     VALUES (
       $1, 'Long road test',
      NULL,
       ST_SetSRID(ST_MakeLine(ST_Point(77, 17), ST_Point(79, 17)), 4326),
       $2
     )
     RETURNING id::text AS id`,
    [workId, reporter.id],
  );
  await pool.query(
    `INSERT INTO officer_assignments
       (work_id, user_id, action, created_by, role, valid_from)
     VALUES ($1, $2, 'GRANT', $2, 'FIELD_OFFICER', CURRENT_TIMESTAMP - interval '1 day')`,
    [workId, reporter.id],
  );
  await pool.query(
    `INSERT INTO app_config (key, value_json)
     VALUES
       ('reporting_week', '{"startDay":3,"startHour":9,"timeZone":"Asia/Kolkata"}'),
       ('field_sync', '{"gpsDistanceLimitMeters":50}')
     ON CONFLICT (key) DO UPDATE
     SET value_json = EXCLUDED.value_json, updated_at = now()`,
  );

  const storage = storageClient();
  const originalSend = storage.send.bind(storage);
  storage.send = async (command) => {
    const key = command.input.Key;
    if (command instanceof HeadObjectCommand) {
      const object = objectStore.get(key);
      if (!object) {
        const error = new Error('Object not found');
        error.name = 'NotFound';
        error.$metadata = { httpStatusCode: 404 };
        throw error;
      }
      return { Metadata: object.metadata, ContentLength: object.body.length };
    }
    if (command instanceof PutObjectCommand) {
      if (objectStore.has(key)) {
        const error = new Error('Object already exists');
        error.name = 'PreconditionFailed';
        error.$metadata = { httpStatusCode: 412 };
        throw error;
      }
      objectStore.set(key, {
        metadata: command.input.Metadata,
        body: Buffer.from(command.input.Body),
      });
      return {};
    }
    throw new Error(`Unexpected S3 command: ${command.constructor.name}`);
  };

  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const reporterToken = createAccessToken(reporter.id);
  const outsiderToken = createAccessToken(outsider.id);
  const deviceTime = new Date();
  const reportId = randomUUID();
  const reportBody = {
    workId: Number(workId),
    client_report_uuid: reportId,
    status: 'Nothing changed',
    deviceTime: deviceTime.toISOString(),
    timeZone: 'Asia/Kolkata',
    progress: 10,
    noChangeReason: 'No measurable change during the visit',
  };
  const postReport = (token, body) => fetch(`${baseUrl}/api/v1/field/reports`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const postPhoto = (token, photoUuid, clientReportUuid, captureTime, expectedSha256 = sha256) => {
    const form = new FormData();
    form.append('client_photo_uuid', photoUuid);
    form.append('client_report_uuid', clientReportUuid);
    form.append('work_id', String(workId));
    form.append('viewpoint', viewpoint.rows[0].id);
    form.append('device_time', captureTime.toISOString());
    form.append('time_zone', 'Asia/Kolkata');
    form.append('latitude', '17.0001');
    form.append('longitude', '78.9998');
    form.append('accuracy', '5');
    form.append('fix_time', captureTime.toISOString());
    form.append('mock_flag', 'false');
    form.append('sha256', expectedSha256);
    form.append('app_version', 'integration-test');
    form.append('photo', new Blob([photoBytes], { type: 'image/jpeg' }), 'capture.jpg');
    return fetch(`${baseUrl}/api/v1/field/photos`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
  };

  try {
    const reportResponses = await Promise.all(
      Array.from({ length: 20 }, () => postReport(reporterToken, reportBody)),
    );
    assert.equal(reportResponses.filter((response) => response.status === 201).length, 1);
    assert.equal(reportResponses.filter((response) => response.status === 200).length, 19);
    const replay = await postReport(reporterToken, reportBody);
    assert.equal(replay.status, 200);
    assert.equal((await postReport(reporterToken, { ...reportBody, progress: 11 })).status, 409);

    const savedReport = await pool.query(
      'SELECT count(*)::int AS count FROM field_reports WHERE client_report_uuid = $1',
      [reportId],
    );
    assert.equal(savedReport.rows[0].count, 1);

    const roundResponse = await fetch(`${baseUrl}/api/v1/field/my-round`, {
      headers: { Authorization: `Bearer ${reporterToken}` },
    });
    assert.equal(roundResponse.status, 200);
    const round = await roundResponse.json();
    const workInRound = round.data.find((item) => item.id === workId);
    assert.ok(workInRound);
    assert.equal(workInRound.lastAcceptedReport, null);
    assert.equal(workInRound.status, 'Source status');

    const capturedAt = new Date();
    const photoResponses = await Promise.all(
      Array.from({ length: 20 }, () => postPhoto(
        reporterToken,
        photoId,
        workIdOngoing,
        capturedAt,
      )),
    );
    assert.equal(photoResponses.filter((response) => response.status === 201).length, 1);
    assert.equal(photoResponses.filter((response) => response.status === 200).length, 19);
    assert.equal(objectStore.size, 1);

    const ongoingReport = {
      workId: Number(workId),
      client_report_uuid: workIdOngoing,
      status: 'Ongoing',
      deviceTime: new Date(capturedAt.getTime() + 1000).toISOString(),
      timeZone: 'Asia/Kolkata',
      progress: 35,
      photoUuids: [photoId],
    };
    assert.equal((await postReport(reporterToken, ongoingReport)).status, 201);
    assert.equal((await postReport(reporterToken, ongoingReport)).status, 200);
    const photoRows = await pool.query(
      `SELECT count(*)::int AS count,
              min(work_file_id)::text AS file_id
       FROM field_photos
       WHERE client_photo_uuid = $1`,
      [photoId],
    );
    assert.equal(photoRows.rows[0].count, 1);
    const fileRows = await pool.query(
      'SELECT count(*)::int AS count FROM work_files WHERE id = $1',
      [photoRows.rows[0].file_id],
    );
    assert.equal(fileRows.rows[0].count, 1);
    assert.deepEqual(objectStore.values().next().value.body, photoBytes);
    const linkedReport = await pool.query(
      `SELECT report_uuid::text AS report_uuid
       FROM field_photos
       WHERE client_photo_uuid = $1`,
      [photoId],
    );
    assert.equal(linkedReport.rows[0].report_uuid, workIdOngoing);
    const ongoingReportRows = await pool.query(
      'SELECT count(*)::int AS count FROM field_reports WHERE client_report_uuid = $1',
      [workIdOngoing],
    );
    assert.equal(ongoingReportRows.rows[0].count, 1);
    const photoGps = await pool.query(
      'SELECT gps_flag FROM field_photos WHERE client_photo_uuid = $1',
      [photoId],
    );
    assert.equal(photoGps.rows[0].gps_flag, 'ok');
    const savedGpsDistance = await pool.query(
      'SELECT gps_distance_meters::double precision AS meters FROM field_photos WHERE client_photo_uuid = $1',
      [photoId],
    );
    assert.ok(savedGpsDistance.rows[0].meters < 50);

    const mismatchUpload = await postPhoto(
      reporterToken,
      randomUUID(),
      randomUUID(),
      new Date(),
      '0'.repeat(64),
    );
    assert.equal(mismatchUpload.status, 422);

    assert.equal((await postReport(outsiderToken, {
      ...reportBody,
      client_report_uuid: unauthorizedReportId,
    })).status, 403);
    assert.equal((await postPhoto(
      outsiderToken,
      unauthorizedPhotoId,
      unauthorizedReportId,
      new Date(),
    )).status, 403);

    const roadDistance = await pool.query(
      `SELECT ST_Distance(
         ST_SetSRID(ST_Point(78.9998, 17.0001), 4326)::geography,
         ST_SetSRID(ST_MakeLine(ST_Point(77, 17), ST_Point(79, 17)), 4326)::geography
       )::double precision AS meters`,
    );
    assert.ok(roadDistance.rows[0].meters < 50);
  } finally {
    storage.send = originalSend;
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    for (const key of configKeys) {
      if (previousByKey.has(key)) {
        await pool.query(
          `UPDATE app_config SET value_json = $2::jsonb, updated_at = now()
           WHERE key = $1`,
          [key, JSON.stringify(previousByKey.get(key))],
        );
      } else {
        await pool.query('DELETE FROM app_config WHERE key = $1', [key]);
      }
    }
    await pool.end();
    storage.destroy();
  }
});
