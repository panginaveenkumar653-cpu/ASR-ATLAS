function getDatabaseConfig() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL must be set before starting the backend');
  }

  const pgSsl = process.env.PGSSL || 'false';
  if (!['true', 'false'].includes(pgSsl)) {
    throw new Error('PGSSL must be true or false');
  }

  return {
    databaseUrl,
    pgSsl: pgSsl === 'true',
  };
}

function getConfig() {
  const database = getDatabaseConfig();
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret || Buffer.byteLength(jwtSecret, 'utf8') < 32) {
    throw new Error('JWT_SECRET must contain at least 32 bytes');
  }

  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer from 1 to 65535');
  }

  const corsOrigins = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
    : [];
  const roadAccessDistanceMeters = Number(process.env.ROAD_ACCESS_DISTANCE_METERS || 500);
  if (!Number.isFinite(roadAccessDistanceMeters) || roadAccessDistanceMeters <= 0) {
    throw new Error('ROAD_ACCESS_DISTANCE_METERS must be a positive number');
  }
  const motorableRoadTypes = [...new Set(
    (process.env.MOTORABLE_ROAD_TYPES || '')
      .split(',')
      .map((roadType) => roadType.trim())
      .filter(Boolean),
  )];
  const loginAccountLimit = positiveIntegerEnv('LOGIN_ACCOUNT_LIMIT', 5);
  const loginIpLimit = positiveIntegerEnv('LOGIN_IP_LIMIT', 30);
  const loginWindowSeconds = positiveIntegerEnv('LOGIN_WINDOW_SECONDS', 900);
  const generalRateLimitWindowSeconds = positiveIntegerEnv(
    'GENERAL_RATE_LIMIT_WINDOW_SECONDS',
    60,
  );
  const generalRateLimitRequests = positiveIntegerEnv(
    'GENERAL_RATE_LIMIT_REQUESTS',
    120,
  );
  const publicHostname = process.env.PUBLIC_HOSTNAME || 'localhost';
  const gpsPoorAccuracyMeters = positiveNumberEnv('GPS_POOR_ACCURACY_METERS', 20);
  const viewpointDistanceMeters = positiveNumberEnv('VIEWPOINT_DISTANCE_METERS', 50);
  const reportingWeekStartDay = positiveIntegerEnv('REPORTING_WEEK_START_DAY', 1);
  if (reportingWeekStartDay > 7) {
    throw new Error('REPORTING_WEEK_START_DAY must be an integer from 1 (Monday) to 7 (Sunday)');
  }
  const reportingWeekStartHour = Number(process.env.REPORTING_WEEK_START_HOUR || 0);
  if (!Number.isInteger(reportingWeekStartHour) || reportingWeekStartHour < 0 || reportingWeekStartHour > 23) {
    throw new Error('REPORTING_WEEK_START_HOUR must be an integer from 0 to 23');
  }
  const reportingWeekTimezone = process.env.REPORTING_WEEK_TIMEZONE || 'Asia/Kolkata';
  const aiJobTimeoutMs = positiveIntegerEnv('AI_JOB_TIMEOUT_MS', 30000);

  const aiProviderConfig = {
    geminiEnabled: process.env.GEMINI_ENABLED === 'true',
    geminiApiKey: process.env.GEMINI_API_KEY || null,
    geminiModel: process.env.GEMINI_MODEL || 'gemini-helium',
    cloudflareEnabled: process.env.CLOUDFLARE_ENABLED === 'true',
    cloudflareAccountId: process.env.CLOUDFLARE_ACCOUNT_ID || null,
    cloudflareApiToken: process.env.CLOUDFLARE_API_TOKEN || null,
    cloudflareModel: process.env.CLOUDFLARE_MODEL || '@cf/meta/llama-3.2-11b-vision-instruct',
    grokEnabled: process.env.GROK_ENABLED === 'true',
    grokApiKey: process.env.GROK_API_KEY || null,
    grokModel: process.env.GROK_MODEL || 'grok-4.7',
  };

  return {
    ...database,
    jwtSecret,
    port,
    corsOrigins,
    roadAccessDistanceMeters,
    motorableRoadTypes,
    loginAccountLimit,
    loginIpLimit,
    loginWindowSeconds,
    generalRateLimitWindowSeconds,
    generalRateLimitRequests,
    publicHostname,
    gpsPoorAccuracyMeters,
    viewpointDistanceMeters,
    reportingWeekStartDay,
    reportingWeekStartHour,
    reportingWeekTimezone,
    aiJobTimeoutMs,
    aiProviderConfig,
  };
}

function positiveIntegerEnv(name, defaultValue) {
  const value = Number(process.env[name] || defaultValue);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

function positiveNumberEnv(name, defaultValue) {
  const value = Number(process.env[name] || defaultValue);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a positive number`);
  }
  return value;
}

function getStorageConfig() {
  const endpoint = process.env.S3_ENDPOINT;
  const region = process.env.S3_REGION;
  const bucket = process.env.S3_BUCKET;
  const accessKeyId = process.env.S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
  if (!endpoint || !region || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error('S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY are required for files');
  }
  const parsedEndpoint = new URL(endpoint);
  if (!['http:', 'https:'].includes(parsedEndpoint.protocol)) {
    throw new Error('S3_ENDPOINT must use HTTP or HTTPS');
  }

  const forcePathStyle = process.env.S3_FORCE_PATH_STYLE || 'true';
  if (!['true', 'false'].includes(forcePathStyle)) {
    throw new Error('S3_FORCE_PATH_STYLE must be true or false');
  }

  return {
    endpoint,
    region,
    bucket,
    accessKeyId,
    secretAccessKey,
    forcePathStyle: forcePathStyle === 'true',
  };
}

module.exports = { getConfig, getDatabaseConfig, getStorageConfig };
