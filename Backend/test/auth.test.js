const { randomBytes } = require('node:crypto');
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://localhost/asr_atlas_test';
process.env.JWT_SECRET = randomBytes(48).toString('base64');

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createAccessToken,
  verifyAccessToken,
  TOKEN_LIFETIME_SECONDS,
} = require('../src/auth/tokens');
const { hashPassword, verifyPassword } = require('../src/auth/passwords');
const { validateAssignmentForRole } = require('../src/auth/assignment-policy');
const { loginHashes } = require('../src/auth/login-attempts');
const {
  hashSecret,
  decryptReplacement,
  encryptReplacement,
  newCsrfToken,
  newRefreshToken,
} = require('../src/auth/refresh-tokens');
const { scopeFor } = require('../src/auth/scope-for');
const { requireBrowserCsrf } = require('../src/middleware/authenticate');

test('issues a short-lived token for a user and rejects a modified token', () => {
  const token = createAccessToken('user-id');

  assert.equal(verifyAccessToken(token).userId, 'user-id');
  assert.equal(TOKEN_LIFETIME_SECONDS, 900);
  assert.throws(() => verifyAccessToken(`${token}x`));
});

test('stores password hashes and verifies passwords without returning the password', async () => {
  const password = 'a-long-test-password';
  const hash = await hashPassword(password);

  assert.notEqual(hash, password);
  assert.match(hash, /^\$argon2id\$/);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword('not-the-password', hash), false);
});

test('allows only role-appropriate single-area assignments', () => {
  assert.doesNotThrow(() => validateAssignmentForRole('FIELD_OFFICER', null, '4'));
  assert.doesNotThrow(() => validateAssignmentForRole('APPROVER', '2', null));
  assert.throws(
    () => validateAssignmentForRole('FIELD_OFFICER', '2', '4'),
    { statusCode: 400 },
  );
  assert.throws(
    () => validateAssignmentForRole('FIELD_OFFICER', '2', null),
    { statusCode: 400 },
  );
  assert.throws(
    () => validateAssignmentForRole('ADMIN', null, null),
    { statusCode: 400 },
  );
});

test('keeps refresh tokens opaque and login rate-limit identifiers irreversible', () => {
  const first = loginHashes('Officer@Example.com', '192.0.2.1');
  const normalized = loginHashes('officer@example.com', '192.0.2.1');

  assert.deepEqual(first, normalized);
  assert.notEqual(first.ipHash, '192.0.2.1');
  assert.notEqual(first.accountHash, 'officer@example.com');
  assert.notEqual(first.accountIpHash, 'officer@example.com');
  const refreshToken = newRefreshToken();
  const csrfToken = newCsrfToken();
  assert.match(refreshToken, /^[A-Za-z0-9_-]{64}$/);
  assert.notEqual(hashSecret(refreshToken), refreshToken);
  assert.notEqual(hashSecret(csrfToken), csrfToken);
});

test('encrypts the replacement refresh credential needed for a bounded retry grace', () => {
  const credentials = {
    refreshToken: newRefreshToken(),
    csrfToken: newCsrfToken(),
  };
  const encrypted = encryptReplacement(credentials);

  assert.notEqual(encrypted, JSON.stringify(credentials));
  assert.deepEqual(decryptReplacement(encrypted), credentials);
});

test('builds least-privilege SQL scopes for every application role', () => {
  for (const role of ['EA', 'FIELD_OFFICER']) {
    const ea = scopeFor({ id: '12', role });
    assert.deepEqual(ea.values, ['12']);
    assert.match(ea.sql, /officer_assignments/);
    assert.match(ea.sql, /valid_from <= CURRENT_TIMESTAMP/);
    assert.match(ea.sql, /valid_to IS NULL OR scoped_oa\.valid_to > CURRENT_TIMESTAMP/);
  }

  for (const role of ['AE_AEE', 'APPROVER', 'DEE', 'EE']) {
    const reviewer = scopeFor({ id: '12', role });
    assert.deepEqual(reviewer.values, ['12']);
    assert.match(reviewer.sql, /jurisdictions/);
    assert.match(reviewer.sql, /department_id/);
    assert.match(reviewer.sql, /NOT EXISTS/);
  }

  assert.equal(scopeFor({ id: '12', role: 'DISTRICT_OFFICER' }).sql, 'w.is_test = false');
  assert.equal(scopeFor({ id: '12', role: 'ADMIN' }).sql, 'false');
  assert.throws(() => scopeFor(
    { id: '12', role: 'EA' },
    { workAlias: 'works; DROP TABLE users', parameterIndex: 1 },
  ), TypeError);
});

test('requires a double-submit CSRF token for browser writes', () => {
  const check = (cookie, header) => {
    let result;
    requireBrowserCsrf(
      {
        method: 'POST',
        get(name) {
          return {
            'x-client-type': 'web',
            cookie,
            'x-csrf-token': header,
          }[name.toLowerCase()];
        },
      },
      {},
      (error) => {
        result = error || null;
      },
    );
    return result;
  };

  assert.equal(check('__Host-asr_csrf=csrf-test-token', 'csrf-test-token'), null);
  assert.equal(check('__Host-asr_csrf=csrf-test-token', 'wrong-token').statusCode, 403);
});
