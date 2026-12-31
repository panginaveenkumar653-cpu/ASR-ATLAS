const {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} = require('node:crypto');
const { getConfig } = require('../config');
const { TOKEN_LIFETIME_SECONDS, createAccessToken } = require('./tokens');

const REFRESH_LIFETIME_SECONDS = 7 * 24 * 60 * 60;
const REFRESH_GRACE_SECONDS = 30;

function hashSecret(value) {
  return createHash('sha256').update(value).digest('hex');
}

function newRefreshToken() {
  return randomBytes(48).toString('base64url');
}

function newCsrfToken() {
  return randomBytes(32).toString('base64url');
}

function encryptReplacement(credentials) {
  const key = createHash('sha256').update(getConfig().jwtSecret).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(credentials), 'utf8'),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}

function decryptReplacement(value) {
  const data = Buffer.from(value, 'base64');
  if (data.length < 29) {
    throw new Error('Stored refresh rotation data is invalid');
  }
  const key = createHash('sha256').update(getConfig().jwtSecret).digest();
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  const plaintext = Buffer.concat([
    decipher.update(data.subarray(28)),
    decipher.final(),
  ]).toString('utf8');
  const result = JSON.parse(plaintext);
  if (
    !result
    || typeof result.refreshToken !== 'string'
    || (result.csrfToken !== null && typeof result.csrfToken !== 'string')
  ) {
    throw new Error('Stored refresh rotation data is invalid');
  }
  return result;
}

async function insertRefreshFamily(client, userId, tokenVersion, clientType) {
  const familyId = randomUUID();
  const refreshToken = newRefreshToken();
  const csrfToken = clientType === 'web' ? newCsrfToken() : null;
  const expiresAt = new Date(Date.now() + REFRESH_LIFETIME_SECONDS * 1000);

  await client.query(
    `INSERT INTO refresh_token_families (id, user_id, client_type)
     VALUES ($1, $2, $3)`,
    [familyId, userId, clientType],
  );
  await client.query(
    `INSERT INTO refresh_tokens (id, family_id, token_hash, csrf_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      randomUUID(),
      familyId,
      hashSecret(refreshToken),
      csrfToken ? hashSecret(csrfToken) : null,
      expiresAt,
    ],
  );

  return {
    accessToken: createAccessToken(userId, Number(tokenVersion)),
    expiresIn: TOKEN_LIFETIME_SECONDS,
    refreshToken,
    csrfToken,
  };
}

module.exports = {
  REFRESH_LIFETIME_SECONDS,
  REFRESH_GRACE_SECONDS,
  decryptReplacement,
  encryptReplacement,
  hashSecret,
  insertRefreshFamily,
  newCsrfToken,
  newRefreshToken,
};
