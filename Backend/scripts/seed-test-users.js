require('dotenv').config();

const { Pool } = require('pg');
const { hashPassword } = require('../src/auth/passwords');

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const productionDatabaseUrl = process.env.DATABASE_URL;

function requiredValue(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} must be set`);
  }
  return value;
}

async function main() {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('Refusing to seed test accounts unless NODE_ENV=test');
  }
  if (!testDatabaseUrl || !productionDatabaseUrl || testDatabaseUrl === productionDatabaseUrl) {
    throw new Error('Set separate TEST_DATABASE_URL and DATABASE_URL values');
  }

  const databaseName = new URL(testDatabaseUrl).pathname.replace(/^\//, '');
  if (!/(^|[_-])test($|[_-])/i.test(databaseName)) {
    throw new Error('TEST_DATABASE_URL must point to a database with "test" in its name');
  }

  const pool = new Pool({
    connectionString: testDatabaseUrl,
    ssl: process.env.PGSSL === 'true' ? true : undefined,
  });
  const productionPool = new Pool({
    connectionString: productionDatabaseUrl,
    ssl: process.env.PGSSL === 'true' ? true : undefined,
  });
  try {
    const [testDatabase, productionDatabase] = await Promise.all([
      pool.query(
        `SELECT current_database() AS name,
                inet_server_addr()::text AS address, inet_server_port() AS port`,
      ),
      productionPool.query(
        `SELECT current_database() AS name,
                inet_server_addr()::text AS address, inet_server_port() AS port`,
      ),
    ]);
    const testIdentity = testDatabase.rows[0];
    const productionIdentity = productionDatabase.rows[0];
    if (!/(^|[_-])test($|[_-])/i.test(testIdentity.name)) {
      throw new Error('Connected database is not identified as a test database');
    }
    if (
      testIdentity.name === productionIdentity.name
      && testIdentity.address === productionIdentity.address
      && testIdentity.port === productionIdentity.port
    ) {
      throw new Error('Test and official database connections resolve to the same database');
    }

    const accounts = [
      {
        role: 'ADMIN',
        email: requiredValue('TEST_ADMIN_EMAIL').trim().toLowerCase(),
        fullName: requiredValue('TEST_ADMIN_NAME').trim(),
        password: requiredValue('TEST_ADMIN_PASSWORD'),
      },
      {
        role: 'FIELD_OFFICER',
        email: requiredValue('TEST_FIELD_OFFICER_EMAIL').trim().toLowerCase(),
        fullName: requiredValue('TEST_FIELD_OFFICER_NAME').trim(),
        password: requiredValue('TEST_FIELD_OFFICER_PASSWORD'),
      },
      {
        role: 'APPROVER',
        email: requiredValue('TEST_APPROVER_EMAIL').trim().toLowerCase(),
        fullName: requiredValue('TEST_APPROVER_NAME').trim(),
        password: requiredValue('TEST_APPROVER_PASSWORD'),
      },
    ];

    for (const account of accounts) {
      const passwordHash = await hashPassword(account.password);
      await pool.query(
        `INSERT INTO users (email, full_name, password_hash, role_id)
         SELECT $1, $2, $3, r.id
         FROM roles r
         WHERE r.code = $4
         ON CONFLICT DO NOTHING`,
        [account.email, account.fullName, passwordHash, account.role],
      );
      console.log(`Test account ready for role ${account.role}`);
    }
  } finally {
    await Promise.all([pool.end(), productionPool.end()]);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
