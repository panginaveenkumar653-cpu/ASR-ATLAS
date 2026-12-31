const bcrypt = require('bcryptjs');
const argon2 = require('argon2');

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

function validatePassword(password) {
  if (typeof password !== 'string') {
    throw new Error('password must be a string');
  }
  const byteLength = Buffer.byteLength(password, 'utf8');
  if (byteLength < 12 || byteLength > 72) {
    throw new Error('password must be between 12 and 72 UTF-8 bytes');
  }
}

async function hashPassword(password) {
  validatePassword(password);
  return argon2.hash(password, ARGON2_OPTIONS);
}

async function verifyPassword(password, passwordHash) {
  if (typeof password !== 'string' || typeof passwordHash !== 'string') {
    return false;
  }
  if (passwordHash.startsWith('$argon2id$')) {
    return argon2.verify(passwordHash, password);
  }
  return bcrypt.compare(password, passwordHash);
}

module.exports = { hashPassword, validatePassword, verifyPassword };
