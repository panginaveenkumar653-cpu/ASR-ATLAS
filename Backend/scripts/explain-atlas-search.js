require('dotenv').config();
const { z } = require('zod');
const pool = require('../src/db/pool');
const { makeSearchQuery } = require('../src/atlas/service');

async function main() {
  const input = z.object({
    userId: z.string().regex(/^[1-9]\d{0,18}$/),
    term: z.string().trim().min(1).max(100),
  }).safeParse({
    userId: process.env.ATLAS_EXPLAIN_USER_ID,
    term: process.env.ATLAS_SEARCH_TERM,
  });
  if (!input.success) {
    throw new Error('Set ATLAS_EXPLAIN_USER_ID and ATLAS_SEARCH_TERM to valid values');
  }

  const account = await pool.query(
    `SELECT atlas_u.id::text AS id, atlas_r.code AS role
     FROM users atlas_u
     JOIN roles atlas_r ON atlas_r.id = atlas_u.role_id
     WHERE atlas_u.id = $1 AND atlas_u.is_active = true`,
    [input.data.userId],
  );
  if (account.rowCount !== 1) {
    throw new Error('ATLAS_EXPLAIN_USER_ID must identify an active account');
  }

  const search = makeSearchQuery(
    { q: input.data.term },
    { id: account.rows[0].id, role: account.rows[0].role },
  );
  const plan = await pool.query(
    `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) ${search.sql}`,
    search.values,
  );
  process.stdout.write(`${plan.rows.map((row) => row['QUERY PLAN']).join('\n')}\n`);
}

main()
  .catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
