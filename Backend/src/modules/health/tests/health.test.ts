import { describe, expect, it } from 'vitest';
import { healthResponseSchema } from '../schema';

describe('health response', () => {
  it('accepts a complete health response', () => {
    expect(healthResponseSchema.parse({
      process: 'ok',
      database: 'connected',
      storage: 'configured',
      queue: 'unknown',
    }).database).toBe('connected');
  });
});
