const jwt = require('jsonwebtoken');
const { getConfig } = require('../config');

const TOKEN_LIFETIME_SECONDS = 15 * 60;

function createAccessToken(userId, tokenVersion = 0) {
  const { jwtSecret } = getConfig();
  return jwt.sign(
    { ver: tokenVersion },
    jwtSecret,
    {
      subject: String(userId),
      issuer: 'asr-atlas',
      expiresIn: TOKEN_LIFETIME_SECONDS,
    },
  );
}

function verifyAccessToken(token) {
  const { jwtSecret } = getConfig();
  const payload = jwt.verify(token, jwtSecret, { issuer: 'asr-atlas' });
  if (!payload || typeof payload.sub !== 'string') {
    throw new Error('Access token subject is missing');
  }
  if (!Number.isSafeInteger(payload.ver) || payload.ver < 0) {
    throw new Error('Access token version is missing');
  }
  return { userId: payload.sub, tokenVersion: payload.ver };
}

module.exports = { TOKEN_LIFETIME_SECONDS, createAccessToken, verifyAccessToken };
