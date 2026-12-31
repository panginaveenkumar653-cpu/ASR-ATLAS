require('dotenv').config();

const { Pool } = require('pg');

async function main() {
  const roleName = process.env.APP_DB_ROLE;
  const password = process.env.APP_DB_PASSWORD;
  if (!roleName || !password) {
    throw new Error('APP_DB_ROLE and APP_DB_PASSWORD are required');
  }
  if (!/^[a-z][a-z0-9_]{1,62}$/i.test(roleName)) {
    throw new Error('APP_DB_ROLE contains invalid identifier characters');
  }
  if (roleName === 'postgres') {
    throw new Error('APP_DB_ROLE must not be the migration owner');
  }
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.PGSSL === 'true' ? true : undefined,
  });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      'SELECT 1 FROM pg_roles WHERE rolname = $1',
      [roleName],
    );
    const passwordLiteral = await client.query(
      'SELECT quote_literal($1) AS value',
      [password],
    );
    if (existing.rowCount) {
      await client.query(
        `ALTER ROLE "${roleName}" NOINHERIT LOGIN PASSWORD ${passwordLiteral.rows[0].value}`,
      );
    } else {
      await client.query(
        `CREATE ROLE "${roleName}" NOINHERIT LOGIN PASSWORD ${passwordLiteral.rows[0].value}`,
      );
    }
    const tables = await client.query(
      `SELECT tablename
       FROM pg_tables
       WHERE schemaname = 'public'
       ORDER BY tablename`,
    );
    await client.query(
      `GRANT USAGE ON SCHEMA public TO "${roleName}"`,
    );
    for (const row of tables.rows) {
      await client.query(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."${row.tablename}" TO "${roleName}"`,
      );
    }
    const sequences = await client.query(
      `SELECT sequencename
       FROM pg_sequences
       WHERE schemaname = 'public'
       ORDER BY sequencename`,
    );
    for (const row of sequences.rows) {
      await client.query(
        `GRANT USAGE, SELECT ON SEQUENCE public."${row.sequencename}" TO "${roleName}"`,
      );
    }
    await client.query('COMMIT');
    console.log(`Created or updated database role ${roleName}`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
