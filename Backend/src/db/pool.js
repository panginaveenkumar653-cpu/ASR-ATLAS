const { Pool } = require('pg');
const { getDatabaseConfig } = require('../config');

const config = getDatabaseConfig();
const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: config.pgSsl ? true : undefined,
});

pool.on('error', (error) => {
  console.error('Unexpected PostgreSQL pool error', error);
});

module.exports = pool;
