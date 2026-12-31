const { createHmac } = require('node:crypto');
const { getConfig } = require('../config');

function digest(value) {
  return createHmac('sha256', getConfig().jwtSecret).update(value).digest('hex');
}

function loginHashes(email, ip) {
  const normalizedEmail = email.trim().toLowerCase();
  return {
    ipHash: digest(`ip\0${ip}`),
    accountHash: digest(`account\0${normalizedEmail}`),
    accountIpHash: digest(`account-ip\0${normalizedEmail}\0${ip}`),
  };
}

async function lockAndCountFailures(client, hashes) {
  await client.query(
    'SELECT pg_advisory_xact_lock(hashtext($1)::bigint)',
    [`ip:${hashes.ipHash}`],
  );
  await client.query(
    'SELECT pg_advisory_xact_lock(hashtext($1)::bigint)',
    [`account-ip:${hashes.accountIpHash}`],
  );
  await client.query(
    'SELECT pg_advisory_xact_lock(hashtext($1)::bigint)',
    [`account:${hashes.accountHash}`],
  );

  const { loginWindowSeconds } = getConfig();
  const result = await client.query(
    `SELECT
       (SELECT count(*)::integer FROM login_failures
        WHERE ip_hash = $1
          AND failed_at >= now() - make_interval(secs => $3)) AS ip_failures,
       (SELECT count(*)::integer FROM login_failures
        WHERE account_hash = $2
          AND failed_at >= now() - make_interval(secs => $3)) AS account_failures`,
    [hashes.ipHash, hashes.accountHash, loginWindowSeconds],
  );
  return result.rows[0];
}

async function recordLoginFailure(client, hashes) {
  await client.query(
    `INSERT INTO login_failures (ip_hash, account_hash, account_ip_hash)
     VALUES ($1, $2, $3)`,
    [hashes.ipHash, hashes.accountHash, hashes.accountIpHash],
  );
}

module.exports = { lockAndCountFailures, loginHashes, recordLoginFailure };
