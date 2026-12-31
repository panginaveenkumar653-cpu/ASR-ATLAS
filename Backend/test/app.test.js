const { randomBytes } = require('node:crypto');
process.env.DATABASE_URL = 'postgres://localhost/asr_atlas_test';
process.env.JWT_SECRET = randomBytes(48).toString('base64');

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const pool = require('../src/db/pool');

let server;
let baseUrl;

test.before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  await pool.end();
});

test('protects health, profile, user and assignment endpoints without a token', async () => {
  const paths = [
    '/api/v1/health',
    '/api/v1/me',
    '/api/v1/users',
    '/api/v1/assignments',
  ];

  for (const path of paths) {
    const response = await fetch(`${baseUrl}${path}`);
    assert.equal(response.status, 401, path);
  }
});

test('keeps login public while validating its request shape', async () => {
  const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Client-Type': 'android',
    },
    body: JSON.stringify({}),
  });

  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.message, 'email and password are required');
  assert.equal(body.code, 'HTTP_400');
  assert.equal(typeof body.requestId, 'string');
});

test('protects work list and file routes before database access', async () => {
  const paths = [
    '/api/v1/works',
    '/api/v1/works/1',
    '/api/v1/works/1/money',
    '/api/v1/works/1/officers',
    '/api/v1/works/1/handover',
    '/api/v1/works/1/files/1',
    '/api/v1/issues/1/close',
  ];

  for (const path of paths) {
    const response = await fetch(`${baseUrl}${path}`);
    assert.equal(response.status, 401, path);
  }
});

test('protects field capture and review routes before database access', async () => {
  const paths = [
    '/api/v1/field/works',
    '/api/v1/field/works/1/viewpoints',
    '/api/v1/field/my-round',
  ];

  for (const path of paths) {
    const response = await fetch(`${baseUrl}${path}`);
    assert.equal(response.status, 401, path);
  }

  for (const path of ['/api/v1/field/reports', '/api/v1/field/photos']) {
    const response = await fetch(`${baseUrl}${path}`, { method: 'POST' });
    assert.equal(response.status, 401, path);
  }
});

test('protects dashboard queues before database access', async () => {
  for (const path of [
    '/api/v1/dashboard/queues',
    '/api/v1/dashboard/queues/missing_reports',
    '/api/v1/dashboard/queues/delayed/export',
  ]) {
    const response = await fetch(`${baseUrl}${path}`);
    assert.equal(response.status, 401, path);
  }
});
