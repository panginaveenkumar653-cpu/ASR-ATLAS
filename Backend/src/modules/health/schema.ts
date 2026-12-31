import { z } from 'zod';

export const healthResponseSchema = z.object({
  process: z.enum(['ok', 'degraded']),
  database: z.enum(['connected', 'unavailable']),
  storage: z.enum(['configured', 'unconfigured', 'unavailable']),
  queue: z.enum(['ok', 'unknown', 'stopped']),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
