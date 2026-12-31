require('dotenv').config();
const { z } = require('zod');

if (!process.env.ATLAS_POSTGIS_TEST_URL) {
  throw new Error('ATLAS_POSTGIS_TEST_URL must point to an isolated PostGIS test database');
}
process.env.DATABASE_URL = process.env.ATLAS_POSTGIS_TEST_URL;

const pool = require('../src/db/pool');
const { getAccessDifferences } = require('../src/habitations/service');

async function main() {
  await pool.query('SELECT postgis_full_version()');
  const compared = await pool.query(
    `SELECT count(*)::text AS count
     FROM habitations h
     WHERE h.is_test = false
       AND EXISTS (
         SELECT 1
         FROM habitation_access ha
         WHERE ha.habitation_id = h.id
           AND ha.basis = 'map_check'
           AND ha.is_test = false
       )`,
  );
  const mismatches = await getAccessDifferences();
  const report = {
    compared: Number(z.string().regex(/^\d+$/).parse(compared.rows[0].count)),
    mismatches: mismatches.length,
    differences: mismatches,
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

main()
  .catch((error) => {
    const code = typeof error.code === 'string' ? error.code : 'unknown';
    process.stderr.write(`Habitation access reconciliation failed (database error ${code}).\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
