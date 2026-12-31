const { randomUUID, randomBytes } = require('node:crypto');
const test = require('node:test');
const assert = require('node:assert/strict');

const testDatabaseUrl = process.env.FIELD_REVIEW_TEST_DATABASE_URL;
if (testDatabaseUrl) {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.JWT_SECRET = randomBytes(48).toString('base64');
  process.env.S3_ENDPOINT = process.env.S3_ENDPOINT || 'http://127.0.0.1:9000';
  process.env.S3_REGION = process.env.S3_REGION || 'us-east-1';
  process.env.S3_BUCKET = process.env.S3_BUCKET || 'field-review-test';
  process.env.S3_ACCESS_KEY_ID = process.env.S3_ACCESS_KEY_ID || 'test-access';
  process.env.S3_SECRET_ACCESS_KEY = process.env.S3_SECRET_ACCESS_KEY || 'test-secret';
}

test('review decisions are scoped, single-winner, and monotonic', {
  skip: !testDatabaseUrl && 'Set FIELD_REVIEW_TEST_DATABASE_URL to an isolated migrated PostGIS database',
}, async () => {
  const app = require('../src/app');
  const pool = require('../src/db/pool');
  const { createAccessToken } = require('../src/auth/tokens');
  const { storageClient } = require('../src/storage/private-storage');

  const suffix = randomUUID();
  const emails = {
    reporter: `review-reporter-${suffix}@test.invalid`,
    first: `review-first-${suffix}@test.invalid`,
    second: `review-second-${suffix}@test.invalid`,
    outsider: `review-outsider-${suffix}@test.invalid`,
  };
  const createdUsers = await pool.query(
    `INSERT INTO users (email, full_name, password_hash, role_id)
     SELECT user_rows.email, user_rows.email, 'integration-test-hash', roles.id
     FROM (VALUES
       ($1::text, 'FIELD_OFFICER'),
       ($2::text, 'AE_AEE'),
       ($3::text, 'DEE'),
       ($4::text, 'EE')
     ) AS user_rows(email, role_code)
     JOIN roles ON roles.code = user_rows.role_code
     RETURNING id::text AS id, email`,
    [emails.reporter, emails.first, emails.second, emails.outsider],
  );
  const users = Object.fromEntries(
    createdUsers.rows.map((row) => [row.email, row]),
  );
  const reporter = users[emails.reporter];
  const reviewer = users[emails.first];
  const secondReviewer = users[emails.second];
  const outsideReviewer = users[emails.outsider];
  const department = await pool.query(
    `INSERT INTO departments (name, created_by)
     VALUES ($1, $2) RETURNING id::text AS id`,
    [`Review test ${suffix}`, reporter.id],
  );
  const mandal = await pool.query(
    'INSERT INTO mandals DEFAULT VALUES RETURNING id::text AS id',
  );
  const gp = await pool.query(
    'INSERT INTO gram_panchayats (mandal_id) VALUES ($1) RETURNING id::text AS id',
    [mandal.rows[0].id],
  );
  const habitation = await pool.query(
    'INSERT INTO habitations (gram_panchayat_id) VALUES ($1) RETURNING id::text AS id',
    [gp.rows[0].id],
  );
  const work = await pool.query(
    `INSERT INTO works (work_number, name, department_id, created_by)
     VALUES ($1, 'Review integration work', $2, $3)
     RETURNING id::text AS id`,
    [`REVIEW-${suffix}`, department.rows[0].id, reporter.id],
  );
  const workId = work.rows[0].id;
  const viewpoint = await pool.query(
    `INSERT INTO fixed_viewpoints (work_id, name, location, created_by)
     VALUES ($1, 'Front', ST_SetSRID(ST_Point(78, 17), 4326), $2)
     RETURNING id::text AS id`,
    [workId, reporter.id],
  );
  const backViewpoint = await pool.query(
    `INSERT INTO fixed_viewpoints (work_id, name, location, created_by)
     VALUES ($1, 'Back', ST_SetSRID(ST_Point(78.0001, 17), 4326), $2)
     RETURNING id::text AS id`,
    [workId, reporter.id],
  );
  await pool.query(
    `INSERT INTO work_habitations (work_id, habitation_id, action, created_by)
     VALUES ($1, $2, 'LINK', $3)`,
    [workId, habitation.rows[0].id, reporter.id],
  );
  await pool.query(
    `INSERT INTO jurisdictions (user_id, department_id, gp_id, valid_from)
     VALUES ($1, $2, $3, CURRENT_TIMESTAMP - interval '1 day'),
            ($4, $2, $3, CURRENT_TIMESTAMP - interval '1 day')`,
    [reviewer.id, department.rows[0].id, gp.rows[0].id, secondReviewer.id],
  );

  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
  const tokens = {
    reporter: createAccessToken(reporter.id),
    reviewer: createAccessToken(reviewer.id),
    second: createAccessToken(secondReviewer.id),
    outsider: createAccessToken(outsideReviewer.id),
  };
  const createReport = async ({ userId = reporter.id, deviceTime, stage, progress }) => {
    const reportUuid = randomUUID();
    const inserted = await pool.query(
      `INSERT INTO field_reports
         (report_uuid, client_report_uuid, work_id, viewpoint_id, submitted_by,
          device_time, server_time, stage, progress_percent, work_status, status)
       VALUES ($1, $1, $2, $3, $4, $5, CURRENT_TIMESTAMP, $6, $7, 'Ongoing', 'submitted')
       RETURNING id::text AS id`,
      [
        reportUuid,
        workId,
        viewpoint.rows[0].id,
        userId,
        deviceTime,
        stage,
        progress,
      ],
    );
    return { reportUuid, id: inserted.rows[0].id };
  };
  const createPhoto = async (reportUuid, viewpointId, capturedAt, sha256) => {
    const photoUuid = randomUUID();
    const file = await pool.query(
      `INSERT INTO work_files
         (work_id, object_key, original_filename, media_type, size_bytes,
          category, uploaded_by)
       VALUES ($1, $2, 'review.jpg', 'image/jpeg', 10, 'PHOTO', $3)
       RETURNING id::text AS id`,
      [workId, `private/review-${photoUuid}.jpg`, reporter.id],
    );
    const photo = await pool.query(
      `INSERT INTO field_photos
         (phone_photo_uuid, client_photo_uuid, report_uuid, work_id,
          viewpoint_id, work_file_id, submitted_by, sha256,
          captured_device_time, status, checks)
       VALUES ($1, $1, $2, $3, $4, $5, $6, $7, $8, 'ready', '{"blur":{"status":"not checked"}}')
       RETURNING id::text AS id`,
      [
        photoUuid,
        reportUuid,
        workId,
        viewpointId,
        file.rows[0].id,
        reporter.id,
        sha256,
        capturedAt,
      ],
    );
    return photo.rows[0];
  };
  const postDecision = (token, reportUuid, body = { decision: 'accepted' }) => fetch(
    `${baseUrl}/reviews/${reportUuid}/decision`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
  );

  try {
    const now = Date.now();
    const baseline = await createReport({
      deviceTime: new Date(now - 3 * 86400000),
      stage: 'foundation',
      progress: 25,
    });
    assert.equal((await postDecision(tokens.reviewer, baseline.reportUuid)).status, 201);
    const baselinePhoto = await createPhoto(
      baseline.reportUuid,
      viewpoint.rows[0].id,
      new Date(now - 3 * 86400000),
      randomUUID().replace(/-/g, '').padEnd(64, '0').slice(0, 64),
    );

    const current = await createReport({
      deviceTime: new Date(now - 2 * 86400000),
      stage: 'roof',
      progress: 40,
    });
    await createPhoto(
      current.reportUuid,
      viewpoint.rows[0].id,
      new Date(now - 2 * 86400000),
      randomUUID().replace(/-/g, '').padEnd(64, '0').slice(0, 64),
    );
    await createPhoto(
      current.reportUuid,
      backViewpoint.rows[0].id,
      new Date(now - 2 * 86400000),
      randomUUID().replace(/-/g, '').padEnd(64, '0').slice(0, 64),
    );
    const reviewResponse = await fetch(`${baseUrl}/reviews/${current.reportUuid}`, {
      headers: { Authorization: `Bearer ${tokens.reviewer}` },
    });
    assert.equal(reviewResponse.status, 200);
    const review = await reviewResponse.json();
    assert.equal(review.data.changesSinceLastAccepted.previousReportUuid, baseline.reportUuid);
    assert.deepEqual(
      review.data.changesSinceLastAccepted.changes.map((change) => change.field).sort(),
      ['progressPercent', 'stage'],
    );
    const reviewedPhotos = new Map(review.data.photos.map((photo) => [photo.viewpoint, photo]));
    assert.ok(Math.abs(reviewedPhotos.get('Front').lastAcceptedPhoto.gapDays - 1) < 0.001);
    assert.equal(reviewedPhotos.get('Back').lastAcceptedPhoto, null);
    assert.equal(reviewedPhotos.get('Front').checks.blur.status, 'not checked');

    const concurrent = await Promise.all([
      postDecision(tokens.reviewer, current.reportUuid),
      postDecision(tokens.second, current.reportUuid),
    ]);
    assert.deepEqual(concurrent.map((response) => response.status).sort(), [201, 409]);
    const conflict = await concurrent.find((response) => response.status === 409).json();
    assert.equal(conflict.data.decision.decision, 'accepted');

    const currentWork = await pool.query(
      `SELECT current_report_id::text AS "reportId",
              current_progress_percent::text AS progress
       FROM works WHERE id = $1`,
      [workId],
    );
    assert.equal(currentWork.rows[0].reportId, current.id);
    assert.equal(currentWork.rows[0].progress, '40.00');

    const lateOld = await createReport({
      deviceTime: new Date(now - 5 * 86400000),
      stage: 'site preparation',
      progress: 10,
    });
    assert.equal((await postDecision(tokens.reviewer, lateOld.reportUuid)).status, 201);
    const unchangedWork = await pool.query(
      `SELECT current_report_id::text AS "reportId",
              current_progress_percent::text AS progress
       FROM works WHERE id = $1`,
      [workId],
    );
    assert.equal(unchangedWork.rows[0].reportId, current.id);
    assert.equal(unchangedWork.rows[0].progress, '40.00');

    const ownReport = await createReport({
      userId: reviewer.id,
      deviceTime: new Date(now - 1 * 86400000),
      stage: 'self review',
      progress: 45,
    });
    assert.equal((await postDecision(tokens.reviewer, ownReport.reportUuid)).status, 403);

    const restrictedReport = await createReport({
      deviceTime: new Date(now),
      stage: 'outside area',
      progress: 50,
    });
    assert.equal(
      (await postDecision(tokens.outsider, restrictedReport.reportUuid)).status,
      403,
    );

    const returned = await createReport({
      deviceTime: new Date(now + 1000),
      stage: 'return test',
      progress: 55,
    });
    assert.equal((await postDecision(tokens.second, returned.reportUuid, {
      decision: 'returned',
      reason: 'Provide a clearer quantity measurement',
      deadline: new Date(now + 2 * 86400000).toISOString(),
    })).status, 201);
    const returnedState = await pool.query(
      'SELECT status FROM field_reports WHERE report_uuid = $1',
      [returned.reportUuid],
    );
    assert.equal(returnedState.rows[0].status, 'returned');

    const duplicateReport = await createReport({
      deviceTime: new Date(now + 2 * 86400000),
      stage: 'duplicate test',
      progress: 56,
    });
    const duplicateHash = 'd'.repeat(64);
    await createPhoto(
      duplicateReport.reportUuid,
      viewpoint.rows[0].id,
      new Date(now + 2 * 86400000),
      duplicateHash,
    );
    await createPhoto(
      duplicateReport.reportUuid,
      viewpoint.rows[0].id,
      new Date(now + 2 * 86400000 + 1000),
      duplicateHash,
    );
    assert.equal((await postDecision(tokens.reviewer, duplicateReport.reportUuid)).status, 409);

    const photoLink = await fetch(`${baseUrl}/photos/${baselinePhoto.id}/url`, {
      headers: { Authorization: `Bearer ${tokens.reviewer}` },
    });
    assert.equal(photoLink.status, 200);
    const signedLink = (await photoLink.json()).data.url;
    assert.equal(new URL(signedLink).searchParams.get('X-Amz-Expires'), '300');
    assert.equal(photoLink.headers.get('cache-control'), 'no-store');
    assert.equal((await fetch(`${baseUrl}/photos/${baselinePhoto.id}/url`, {
      headers: { Authorization: `Bearer ${tokens.outsider}` },
    })).status, 403);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await pool.end();
    storageClient().destroy();
  }
});
