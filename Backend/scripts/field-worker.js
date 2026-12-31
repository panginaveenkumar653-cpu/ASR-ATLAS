require('dotenv').config();

const pool = require('../src/db/pool');
const { getConfig, getStorageConfig } = require('../src/config');
const { storageClient } = require('../src/storage/private-storage');
const { GetObjectCommand } = require('@aws-sdk/client-s3');
const { runAiAdapters } = require('../src/ai/adapters');
const {
  angularDifference,
  checkedResult,
  exactDuplicateResult,
  featureMatchResult,
  imageQualityResults,
  notCheckedResult,
  perceptualMatchFinding,
  PHOTO_CHECK_VERSION,
} = require('../src/field/photo-check-logic');
const { spawn } = require('node:child_process');
const path = require('node:path');

const POLL_MS = 1000;
const LOCK_OWNER = `field-worker:${process.pid}:${Date.now()}`;

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function downloadFile(objectKey) {
  const storage = storageClient();
  const { bucket } = getStorageConfig();
  const response = await storage.send(new GetObjectCommand({
    Bucket: bucket,
    Key: objectKey,
  }));
  return {
    buffer: await streamToBuffer(response.Body),
    mediaType: response.ContentType,
  };
}

function hammingDistance(left, right) {
  if (!left || !right || left.length !== right.length) {
    return 64;
  }
  let distance = 0;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      distance += 1;
    }
  }
  return distance;
}

function opencvCheck(payload, timeoutMs = 30000) {
  const executable = process.env.PYTHON_EXECUTABLE
    || (process.platform === 'win32' ? 'python' : 'python3');
  const script = path.join(__dirname, '..', 'opencv-worker', 'main.py');
  return new Promise((resolve, reject) => {
    const child = spawn(executable, [script], {
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const stdout = [];
    const stderr = [];
    let stdoutLength = 0;
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(new Error('OpenCV check exceeded its time limit'));
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdoutLength += chunk.length;
      if (stdoutLength > 16 * 1024 * 1024) {
        child.kill('SIGKILL');
        finish(new Error('OpenCV output exceeded its size limit'));
        return;
      }
      stdout.push(chunk);
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.reduce((length, item) => length + item.length, 0) < 8192) {
        stderr.push(chunk);
      }
    });
    child.once('error', (error) => finish(error));
    child.once('close', (code) => {
      if (settled) return;
      if (code !== 0) {
        finish(new Error(
          Buffer.concat(stderr).toString('utf8').slice(0, 500)
          || `OpenCV process exited with code ${code}`,
        ));
        return;
      }
      try {
        finish(null, JSON.parse(Buffer.concat(stdout).toString('utf8')));
      } catch (error) {
        finish(new Error(`OpenCV returned invalid JSON: ${error.message}`));
      }
    });
    child.stdin.on('error', (error) => {
      child.kill('SIGKILL');
      finish(error);
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

function appConfigObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const numberAt = (object, key) => {
    const number = object?.[key];
    return typeof number === 'number' && Number.isFinite(number) ? number : null;
  };
  const settings = {
    version: typeof value.version === 'string' && value.version.trim()
      ? value.version.trim()
      : null,
    phash: numberAt(value.perceptualHash, 'maxDistance'),
    blur: numberAt(value.imageQuality, 'minLaplacianVariance'),
    brightnessMin: numberAt(value.imageQuality, 'minBrightness'),
    brightnessMax: numberAt(value.imageQuality, 'maxBrightness'),
    featureMatches: numberAt(value.featureMatching, 'minMatches'),
    featureRatio: numberAt(value.featureMatching, 'minMatchRatio'),
    wrongViewMargin: numberAt(value.featureMatching, 'wrongViewpointMargin'),
    gps: numberAt(value.gps, 'maxDistanceMeters'),
    compass: numberAt(value.compass, 'maxDifferenceDegrees'),
  };
  if (
    !settings.version
    || Object.values(settings).some((entry) => entry === null)
    || settings.phash < 0
    || settings.phash > 64
    || settings.blur < 0
    || settings.brightnessMin < 0
    || settings.brightnessMax > 255
    || settings.brightnessMin >= settings.brightnessMax
    || settings.featureMatches < 1
    || !Number.isSafeInteger(settings.featureMatches)
    || settings.featureRatio <= 0
    || settings.featureRatio > 1
    || settings.wrongViewMargin < 0
    || settings.wrongViewMargin > 1
    || settings.gps <= 0
    || settings.compass <= 0
    || settings.compass > 180
  ) {
    return null;
  }
  return settings;
}

async function loadPhotoCheckSettings(client) {
  const result = await client.query(
    "SELECT value_json FROM app_config WHERE key = 'photo_checks'",
  );
  return result.rowCount ? appConfigObject(result.rows[0].value_json) : null;
}

async function processPhotoJob(client, job) {
  const photo = await client.query(
    `SELECT fp.id::text AS id, fp.report_uuid::text AS "reportUuid",
            fp.work_id::text AS "workId",
            fp.viewpoint_id::text AS "viewpointId",
            fp.sha256, fp.created_at, fp.captured_device_time AS "capturedAt",
            fp.heading_degrees AS heading,
            fp.gps_distance_meters AS "gpsDistance",
            fp.gps_flag AS "gpsFlag",
            fp.gps IS NOT NULL AS "hasGps",
            fv.compass_degrees AS "viewpointHeading",
            report.id::text AS "linkedReportId",
            report.week_start::text AS "weekStart",
            wf.object_key, wf.media_type
     FROM field_photo_jobs job
     JOIN field_photos fp ON fp.id = job.photo_id
     LEFT JOIN field_reports report ON report.report_uuid = fp.report_uuid
     LEFT JOIN fixed_viewpoints fv ON fv.id = fp.viewpoint_id
     JOIN work_files wf ON wf.id = fp.work_file_id
     WHERE job.id = $1`,
    [job.id],
  );
  if (!photo.rowCount) {
    await client.query(
      `UPDATE field_photo_jobs
       SET state = 'completed', completed_at = now()
       WHERE id = $1`,
      [job.id],
    );
    return;
  }
  const row = photo.rows[0];
  if (!row.linkedReportId) {
    await client.query(
      `UPDATE field_photo_jobs
       SET state = 'pending',
           available_at = now() + interval '5 seconds',
           locked_at = NULL,
           lock_owner = NULL,
           last_error = 'Waiting for its report'
       WHERE id = $1`,
      [job.id],
    );
    return;
  }
  await client.query(
    'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
    [row.reportUuid.toLowerCase()],
  );
  const config = await loadPhotoCheckSettings(client);
  const exact = await client.query(
    `SELECT client_photo_uuid::text AS "photoUuid"
     FROM field_photos
     WHERE sha256 = $1 AND id <> $2
     ORDER BY id
     LIMIT 1`,
    [row.sha256, row.id],
  );
  const priorHashes = await client.query(
    `SELECT fp.client_photo_uuid::text AS "photoUuid",
            fp.report_uuid::text AS "reportUuid",
            fp.viewpoint_id::text AS "viewpointId",
            fp.perceptual_hash AS "perceptualHash",
            report.week_start::text AS "weekStart"
     FROM field_photos fp
     JOIN field_reports report ON report.report_uuid = fp.report_uuid
     WHERE fp.work_id = $1
       AND fp.id <> $2
       AND fp.perceptual_hash IS NOT NULL`,
    [row.workId, row.id],
  );
  const viewpointPhotos = await client.query(
    `SELECT DISTINCT ON (fp.viewpoint_id)
            fp.viewpoint_id::text AS "viewpointId",
            fv.name AS viewpoint,
            wf.object_key AS "objectKey"
     FROM field_photos fp
     JOIN fixed_viewpoints fv ON fv.id = fp.viewpoint_id
     JOIN work_files wf ON wf.id = fp.work_file_id
     WHERE fp.work_id = $1
       AND fp.id <> $2
       AND fp.status <> 'rejected_duplicate'
     ORDER BY fp.viewpoint_id, fp.captured_device_time DESC, fp.id DESC`,
    [row.workId, row.id],
  );
  const comparisons = [];
  const failedViewpoints = [];
  let check = null;
  let imageFailure = null;
  const checkDeadline = Date.now() + 30000;
  try {
    const current = await downloadFile(row.object_key);
    const currentBase64 = current.buffer.toString('base64');
    check = await opencvCheck({ image: currentBase64, comparisons: [] });
    for (const reference of viewpointPhotos.rows) {
      try {
        const remainingMs = checkDeadline - Date.now();
        if (remainingMs <= 0) {
          failedViewpoints.push({
            viewpointId: reference.viewpointId,
            reason: 'photo check time limit exceeded',
          });
          continue;
        }
        const file = await downloadFile(reference.objectKey);
        const comparison = await opencvCheck({
          image: currentBase64,
          comparisons: [{
            viewpointId: reference.viewpointId,
            viewpoint: reference.viewpoint,
            image: file.buffer.toString('base64'),
          }],
        }, remainingMs);
        comparisons.push(...comparison.viewpointComparisons);
      } catch (error) {
        failedViewpoints.push({
          viewpointId: reference.viewpointId,
          reason: error.message,
        });
      }
    }
    check.viewpointComparisons = comparisons;
  } catch (error) {
    imageFailure = error.message;
  }

  const version = config?.version || PHOTO_CHECK_VERSION;
  const checks = {
    exactDuplicate: exactDuplicateResult(exact.rows[0]?.photoUuid || null, version),
    perceptualHash: notCheckedResult('image analysis unavailable', config?.phash ?? null, version),
    blur: notCheckedResult('image analysis unavailable', config?.blur ?? null, version),
    brightness: notCheckedResult(
      'image analysis unavailable',
      config ? { min: config.brightnessMin, max: config.brightnessMax } : null,
      version,
    ),
    featureMatching: notCheckedResult(
      'image analysis unavailable',
      config ? {
        minMatches: config.featureMatches,
        minMatchRatio: config.featureRatio,
      } : null,
      version,
    ),
    gps: notCheckedResult(
      'GPS or configured limit unavailable',
      config?.gps ?? null,
      version,
    ),
    compass: notCheckedResult(
      'heading, viewpoint direction, or configured limit unavailable',
      config?.compass ?? null,
      version,
    ),
  };
  let perceptualHash = check?.perceptualHash || null;
  let perceptualDistance = null;
  let status = 'ready';
  let nearMatches = [];
  if (!config) {
    const reason = 'photo_checks app_config is missing or invalid';
    for (const [name, result] of Object.entries(checks)) {
      if (name !== 'exactDuplicate') {
        checks[name] = notCheckedResult(reason, result.limit, version);
      }
    }
  } else if (check) {
    const hashComparisons = priorHashes.rows
      .map((prior) => ({
        ...prior,
        distance: hammingDistance(perceptualHash, prior.perceptualHash),
      }));
    const closestHash = hashComparisons.reduce(
      (closest, prior) => !closest || prior.distance < closest.distance ? prior : closest,
      null,
    );
    const matched = hashComparisons
      .filter((prior) => prior.distance <= config.phash)
      .map((prior) => {
        const { finding, action } = perceptualMatchFinding({
          sameVisit: prior.reportUuid === row.reportUuid,
          differentViewpoint: prior.viewpointId !== row.viewpointId,
          differentWeek: prior.weekStart !== row.weekStart,
        });
        return {
          photoUuid: prior.photoUuid,
          viewpointId: prior.viewpointId,
          distance: prior.distance,
          finding,
          action,
        };
      });
    nearMatches = matched;
    perceptualDistance = closestHash?.distance ?? null;
    checks.perceptualHash = checkedResult(
      perceptualDistance,
      config.phash,
      { checkVersion: version, nearMatches },
    );
    const quality = imageQualityResults(check, config, version);
    checks.blur = quality.blur;
    checks.brightness = quality.brightness;

    if (failedViewpoints.length || !comparisons.length) {
      checks.featureMatching = notCheckedResult(
        failedViewpoints.length
          ? 'one or more viewpoint images could not be checked'
          : 'no saved viewpoint photos',
        { minMatches: config.featureMatches, minMatchRatio: config.featureRatio },
        version,
      );
      checks.featureMatching.failedViewpoints = failedViewpoints;
    } else {
      checks.featureMatching = featureMatchResult(
        check.viewpointComparisons,
        row.viewpointId,
        config,
        version,
      );
    }
  } else {
    const reason = imageFailure || 'image analysis unavailable';
    for (const key of ['perceptualHash', 'blur', 'brightness', 'featureMatching']) {
      checks[key] = notCheckedResult(key === 'featureMatching' && failedViewpoints.length
        ? 'one or more viewpoint images could not be checked'
        : reason, checks[key].limit, version);
    }
  }
  if (row.hasGps && config && row.gpsDistance !== null) {
    checks.gps = checkedResult(
      Number(row.gpsDistance),
      config.gps,
      {
        checkVersion: version,
        finding: Number(row.gpsDistance) <= config.gps ? 'within limit' : 'outside limit',
        gpsFlag: row.gpsFlag,
      },
    );
  }
  if (
    row.heading !== null
    && row.viewpointHeading !== null
    && config
  ) {
    const difference = angularDifference(row.heading, row.viewpointHeading);
    checks.compass = checkedResult(
      difference,
      config.compass,
      { checkVersion: version, finding: difference <= config.compass ? 'aligned' : 'different' },
    );
  }
  if (exact.rowCount) {
    status = 'rejected_duplicate';
  } else if (
    checks.blur.retake
    || checks.brightness.retake
    || nearMatches.some((match) => match.action === 'retake' || match.action === 'ask_for_another_side')
  ) {
    status = 'requires_retake';
  } else if (checks.featureMatching.possibleWrongSide) {
    status = 'review_duplicate';
  }

  await client.query(
    `UPDATE field_photos
     SET perceptual_hash = $2,
         perceptual_hash_distance = $3,
         status = $4,
         checks = $5::jsonb
     WHERE id = $1`,
    [row.id, perceptualHash, perceptualDistance, status, JSON.stringify(checks)],
  );
  await client.query(
    `UPDATE field_photo_jobs
     SET state = 'completed', completed_at = now(), locked_at = NULL
     WHERE id = $1`,
    [job.id],
  );

  if (status === 'ready') {
    const prior = await client.query(
      `SELECT id
       FROM field_photos
       WHERE work_id = $1
         AND viewpoint_id = $2
         AND id != $3
         AND status = 'ready'
       ORDER BY created_at DESC
       LIMIT 1`,
      [row.workId, row.viewpointId, row.id],
    );
    const existingComparison = await client.query(
      `SELECT id FROM field_ai_comparisons
       WHERE current_photo_id = $1
       LIMIT 1`,
      [row.id],
    );
    if (!existingComparison.rowCount) {
      if (!prior.rowCount) {
        await client.query(
          `INSERT INTO field_ai_comparisons
             (work_id, viewpoint_id, current_photo_id, baseline_photo_id, status)
           VALUES ($1, $2, $3, $3, 'baseline_saved')
           RETURNING id`,
          [row.workId, row.viewpointId, row.id],
        );
      } else {
        const priorPhoto = await client.query(
          `SELECT created_at FROM field_photos WHERE id = $1`,
          [prior.rows[0].id],
        );
        const gapDays = Math.max(
          0,
          Math.floor(
            (new Date(row.created_at).getTime() - new Date(priorPhoto.rows[0].created_at).getTime())
            / 86400000,
          ),
        );
        const comparisonStatus = gapDays > 7 ? 'missing_week' : 'pending';
        const comparison = await client.query(
          `INSERT INTO field_ai_comparisons
             (work_id, viewpoint_id, current_photo_id,
              baseline_photo_id, previous_photo_id, status, gap_days)
           VALUES ($1, $2, $3, $4, $4, $5, $6)
           RETURNING id`,
          [
            row.workId,
            row.viewpointId,
            row.id,
            prior.rows[0].id,
            comparisonStatus,
            gapDays,
          ],
        );
        if (gapDays <= 7) {
          await client.query(
            'INSERT INTO field_ai_jobs (comparison_id) VALUES ($1)',
            [comparison.rows[0].id],
          );
        }
      }

      async function processAiJob(client, job) {
        const comparison = await client.query(
          `SELECT c.id::text AS id, c.work_id::text AS "workId",
                  c.viewpoint_id::text AS "viewpointId",
                  c.status,
                  current_file.object_key AS "currentKey",
                  current_file.media_type AS "currentMediaType",
                  previous_file.object_key AS "previousKey",
                  previous_file.media_type AS "previousMediaType"
           FROM field_ai_jobs job
           JOIN field_ai_comparisons c ON c.id = job.comparison_id
           JOIN field_photos current_photo ON current_photo.id = c.current_photo_id
           JOIN work_files current_file ON current_file.id = current_photo.work_file_id
           JOIN field_photos previous_photo ON previous_photo.id = c.previous_photo_id
           JOIN work_files previous_file ON previous_file.id = previous_photo.work_file_id
           WHERE job.id = $1`,
          [job.id],
        );
        if (!comparison.rowCount) {
          await client.query(
            `UPDATE field_ai_jobs
             SET state = 'completed', completed_at = now(), locked_at = NULL
             WHERE id = $1`,
            [job.id],
          );
          return;
        }
        const row = comparison.rows[0];
        const [previous, current] = await Promise.all([
          downloadFile(row.previousKey),
          downloadFile(row.currentKey),
        ]);
        const config = getConfig();
        try {
          const outcome = await runAiAdapters({
            ...config.aiProviderConfig,
            timeoutMs: config.aiJobTimeoutMs,
          }, {
            base64: previous.buffer.toString('base64'),
            mediaType: row.previousMediaType || 'image/jpeg',
          }, {
            base64: current.buffer.toString('base64'),
            mediaType: row.currentMediaType || 'image/jpeg',
          });
          await client.query(
            `UPDATE field_ai_comparisons
             SET status = 'completed',
                 provider = $2,
                 model = $3,
                 model_version = $4,
                 result = $5::jsonb,
                 completed_at = now()
             WHERE id = $1`,
            [
              row.id,
              outcome.provider,
              outcome.model,
              outcome.modelVersion,
              JSON.stringify(outcome.result),
            ],
          );
          await client.query(
            `SELECT pg_notify('asr_field_events', $1)`,
            [JSON.stringify({
              eventType: 'field_ai.result',
              workId: String(row.workId),
              comparisonId: String(row.id),
              status: 'completed',
            })],
          );
          await client.query(
            `UPDATE field_ai_jobs
             SET state = 'completed',
                 provider_attempt_order = $2,
                 completed_at = now(),
                 locked_at = NULL
             WHERE id = $1`,
            [job.id, outcome.attemptOrder],
          );
        } catch (caught) {
          const failure = caught.error || caught;
          const attemptOrder = caught.attemptOrder || [];
          const nextAttempt = Number(job.attempts) + 1;
          const delaySeconds = Math.min(900, 30 * (2 ** Math.min(nextAttempt - 1, 5)));
          await client.query(
            `UPDATE field_ai_comparisons
             SET status = 'ai_pending',
                 error_code = $2
             WHERE id = $1`,
            [
              row.id,
              failure.status ? `HTTP_${failure.status}` : 'PROVIDER_ERROR',
            ],
          );
          await client.query(
            `UPDATE field_ai_jobs
             SET state = 'pending',
                 provider_attempt_order = $2,
                 attempts = $3,
                 available_at = now() + make_interval(secs => $4),
                 locked_at = NULL,
                 last_error = $5
             WHERE id = $1`,
            [
              job.id,
              attemptOrder,
              nextAttempt,
              delaySeconds,
              failure.message?.slice(0, 500) || 'AI provider unavailable',
            ],
          );
        }
      }

      async function claimAndProcess() {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const photoJob = await client.query(
            `SELECT id, attempts
             FROM field_photo_jobs
             WHERE state = 'pending'
               AND available_at <= now()
             ORDER BY id
             FOR UPDATE SKIP LOCKED
             LIMIT 1`,
          );
          if (photoJob.rowCount) {
            await client.query(
              `UPDATE field_photo_jobs
               SET state = 'running',
                   attempts = attempts + 1,
                   locked_at = now(),
                   lock_owner = $2
               WHERE id = $1`,
              [photoJob.rows[0].id, LOCK_OWNER],
            );
            await client.query('COMMIT');
            const workerClient = await pool.connect();
            try {
              await workerClient.query('BEGIN');
              await processPhotoJob(workerClient, photoJob.rows[0]);
              await workerClient.query('COMMIT');
            } catch (error) {
              await workerClient.query('ROLLBACK');
              await pool.query(
                `UPDATE field_photo_jobs
                 SET state = 'pending',
                     available_at = now() + interval '30 seconds',
                     locked_at = NULL,
                     last_error = $2
                 WHERE id = $1`,
                [photoJob.rows[0].id, error.message?.slice(0, 500)],
              );
            } finally {
              workerClient.release();
            }
            return;
          }

          const aiJob = await client.query(
            `SELECT id, attempts
             FROM field_ai_jobs
             WHERE state = 'pending'
               AND available_at <= now()
             ORDER BY id
             FOR UPDATE SKIP LOCKED
             LIMIT 1`,
          );
          if (aiJob.rowCount) {
            await client.query(
              `UPDATE field_ai_jobs
               SET state = 'running',
                   attempts = attempts + 1,
                   locked_at = now(),
                   lock_owner = $2
               WHERE id = $1`,
              [aiJob.rows[0].id, LOCK_OWNER],
            );
            await client.query('COMMIT');
            const workerClient = await pool.connect();
            try {
              await workerClient.query('BEGIN');
              await processAiJob(workerClient, aiJob.rows[0]);
              await workerClient.query('COMMIT');
            } catch (error) {
              await workerClient.query('ROLLBACK');
              await pool.query(
                `UPDATE field_ai_jobs
                 SET state = 'pending',
                     available_at = now() + interval '30 seconds',
                     locked_at = NULL,
                     last_error = $2
                 WHERE id = $1`,
                [aiJob.rows[0].id, error.message?.slice(0, 500)],
              );
            } finally {
              workerClient.release();
            }
            return;
          }
          await client.query('ROLLBACK');
        } catch (error) {
          await client.query('ROLLBACK');
          console.error(error);
        } finally {
          client.release();
        }
      }

      setInterval(claimAndProcess, POLL_MS);
      claimAndProcess();

      async function shutdown() {
        await pool.end();
        process.exit(0);
      }

      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    }
  }
}
