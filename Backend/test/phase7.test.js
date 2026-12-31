const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const backend = path.join(__dirname, '..');

test('deployment templates contain no real secrets', () => {
  const env = fs.readFileSync(path.join(backend, '.env.example'), 'utf8');
  assert.doesNotMatch(env, /AKIA[0-9A-Z]{16}/);
  assert.doesNotMatch(env, /-----BEGIN [^-]+PRIVATE KEY-----/);
  assert.match(env, /PUBLIC_HOSTNAME=localhost/);
  assert.match(env, /JWT_SECRET=/);
});

test('Docker Compose keeps database and private storage internal', () => {
  const compose = fs.readFileSync(path.join(backend, 'compose.yaml'), 'utf8');
  assert.match(compose, /postgres:/);
  assert.match(compose, /minio:/);
  assert.match(compose, /ports:\s*\n\s*- "80:80"/);
  assert.doesNotMatch(compose, /- "5432:5432"/);
  assert.doesNotMatch(compose, /- "9000:9000"/);
  assert.doesNotMatch(compose, /- "3000:3000"/);
});

test('every protected route family has an authentication and area/role anchor', () => {
  const requirements = {
    'src/routes/works.js': ['router.use(authenticate)', 'assertWorkAccess'],
    'src/routes/issues.js': ['router.use(authenticate)', 'issue_closures'],
    'src/routes/field.js': ['router.use(authenticate)', 'assertWorkAccess'],
    'src/routes/dashboard.js': [
      'router.use(authenticate)',
      "require('../auth/scope-for')",
    ],
    'src/routes/admin.js': ['ADMIN', 'audit_log'],
  };
  for (const [file, anchors] of Object.entries(requirements)) {
    const text = fs.readFileSync(path.join(backend, file), 'utf8');
    for (const anchor of anchors) {
      assert.ok(text.includes(anchor), `${file} missing ${anchor}`);
    }
  }
});
