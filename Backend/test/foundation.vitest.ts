import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import request from 'supertest';
import express, { type Express } from 'express';
import { loadEnv } from '../src/config/env';

function createFoundationApp(): Express {
  const app = express();
  app.use(express.json());
  app.get('/health', (_request, response) => {
    response.json({ data: { status: 'ok' } });
  });
  app.post('/validate', (req, res) => {
    const parsed = z.object({ name: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'VALIDATION_ERROR',
        message: 'Invalid input',
        requestId: 'test-request',
      });
      return;
    }
    res.status(200).json({ data: parsed.data });
  });
  app.use(nextNotFound);
  return app;

  function nextNotFound(
    _request: express.Request,
    response: express.Response,
  ): void {
    response.status(404).json({
      code: 'ROUTE_NOT_FOUND',
      message: 'Route not found',
      requestId: 'test-request',
    });
  }
}

describe('foundation API', () => {
  it('reports missing environment setting names', () => {
    expect(() => loadEnv({
      NODE_ENV: 'test',
    })).toThrow(/Missing required setting: (DATABASE_URL|JWT_SECRET)/);
  });
  it('returns a health response', async () => {
    const response = await request(createFoundationApp()).get('/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ data: { status: 'ok' } });
  });

  it('validates JSON input and rejects unknown shape', async () => {
    const valid = await request(createFoundationApp())
      .post('/validate')
      .send({ name: 'Village' });
    expect(valid.status).toBe(200);
    expect(valid.body.data.name).toBe('Village');

    const invalid = await request(createFoundationApp())
      .post('/validate')
      .send({ name: '' });
    expect(invalid.status).toBe(400);
  });

  it('returns the standard route-not-found shape', async () => {
    const response = await request(createFoundationApp()).get('/missing');
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({
      code: 'ROUTE_NOT_FOUND',
      message: 'Route not found',
    });
  });
});
