import { z } from 'zod';
import 'dotenv/config';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().url(),
  PGSSL: z.enum(['true', 'false']).default('false'),
  JWT_SECRET: z.string().min(32),
  CORS_ORIGIN: z.string().default(''),
  PUBLIC_HOSTNAME: z.string().default('localhost'),
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: z.enum(['true', 'false']).default('true'),
  LOGIN_ACCOUNT_LIMIT: z.coerce.number().int().positive().default(5),
  LOGIN_IP_LIMIT: z.coerce.number().int().positive().default(30),
  LOGIN_WINDOW_SECONDS: z.coerce.number().int().positive().default(900),
  GENERAL_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
  GENERAL_RATE_LIMIT_REQUESTS: z.coerce.number().int().positive().default(120),
  GPS_POOR_ACCURACY_METERS: z.coerce.number().positive().default(20),
  VIEWPOINT_DISTANCE_METERS: z.coerce.number().positive().default(50),
  REPORTING_WEEK_START_DAY: z.coerce.number().int().min(1).max(7).default(1),
  REPORTING_WEEK_START_HOUR: z.coerce.number().int().min(0).max(23).default(0),
  REPORTING_WEEK_TIMEZONE: z.string().default('Asia/Kolkata'),
  AI_JOB_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  GEMINI_ENABLED: z.enum(['true', 'false']).default('false'),
  CLOUDFLARE_ENABLED: z.enum(['true', 'false']).default('false'),
  GROK_ENABLED: z.enum(['true', 'false']).default('false'),
}).superRefine((env, context) => {
  if (env.NODE_ENV === 'production') {
    for (const name of [
      'S3_ENDPOINT',
      'S3_REGION',
      'S3_BUCKET',
      'S3_ACCESS_KEY_ID',
      'S3_SECRET_ACCESS_KEY',
    ] as const) {
      if (!env[name]) {
        context.addIssue({
          code: 'custom',
          path: [name],
          message: `Missing required setting: ${name}`,
        });
      }
    }
  }
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(input: NodeJS.ProcessEnv = process.env): Env {
  for (const requiredName of ['DATABASE_URL', 'JWT_SECRET'] as const) {
    if (
      input[requiredName] === undefined
      || input[requiredName] === ''
    ) {
      throw new Error(`Missing required setting: ${requiredName}`);
    }
  }
  const parsed = envSchema.safeParse(input);
  if (!parsed.success) {
    const customMissing = parsed.error.issues
      .filter((issue) => issue.code === 'custom')
      .map((issue) => issue.message)
      .filter((message) => message.startsWith('Missing required setting:'));
    if (customMissing.length) {
      throw new Error(customMissing.join('; '));
    }
    const missing = parsed.error.issues
      .filter((issue) => issue.code === 'invalid_type' && 'input' in issue && issue.input === undefined)
      .map((issue) => issue.path.join('.'))
      .filter((name) => name.length > 0);
    if (missing.length) {
      throw new Error(`Missing required setting: ${missing.join(', ')}`);
    }
    throw new Error(`Invalid environment setting: ${parsed.error.issues
      .map((issue) => issue.path.join('.'))
      .join(', ')}`);
  }
  return parsed.data;
}
