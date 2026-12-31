require('dotenv').config();

const { Pool } = require('pg');

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const productionDatabaseUrl = process.env.DATABASE_URL;
const testApiUrl = process.env.TEST_API_URL || 'http://127.0.0.1:3000';
const accessToken = process.env.TEST_ADMIN_ACCESS_TOKEN;

function shuffled(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

async function main() {
  if (!testDatabaseUrl) {
    console.log('SKIP: TEST_DATABASE_URL is not configured');
    return;
  }
  if (!accessToken) {
    throw new Error('TEST_ADMIN_ACCESS_TOKEN is required');
  }
  if (
    productionDatabaseUrl
    && testDatabaseUrl === productionDatabaseUrl
  ) {
    throw new Error('Refusing to run against the production DATABASE_URL');
  }
  const databaseName = new URL(testDatabaseUrl).pathname.replace(/^\//, '');
  if (!/(^|[_-])test($|[_-])/i.test(databaseName)) {
    throw new Error('TEST_DATABASE_URL must point to a database identified as test');
  }

  const pool = new Pool({
    connectionString: testDatabaseUrl,
    ssl: process.env.PGSSL === 'true' ? true : undefined,
  });
  try {
    const mandals = await pool.query(
      `SELECT id::text AS id
       FROM mandals
       ORDER BY id`,
    );
    if (mandals.rows.length !== 11) {
      throw new Error(`Expected 11 test mandals; found ${mandals.rows.length}`);
    }

    const villages = await pool.query(
      `SELECT h.id::text AS "habitationId",
              gp.id::text AS "gpId",
              gp.mandal_id::text AS "mandalId"
       FROM habitations h
       JOIN gram_panchayats gp ON gp.id = h.gram_panchayat_id
       WHERE h.id IS NOT NULL
       ORDER BY random()
       LIMIT 20`,
    );
    if (villages.rows.length < 20) {
      throw new Error(`Found only ${villages.rows.length} test villages; need at least 20`);
    }
    const villageMandals = new Set(villages.rows.map((row) => row.mandalId));
    if (villageMandals.size < 11) {
      throw new Error(
        `Random 20-village sample covers ${villageMandals.size} mandals; need all 11`,
      );
    }

    const works = await pool.query(
      `WITH ranked_links AS (
         SELECT work_id, habitation_id, action,
                row_number() OVER (
                  PARTITION BY work_id, habitation_id ORDER BY id DESC
                ) AS position
       FROM work_habitations
      )
       SELECT DISTINCT w.id::text AS "workId",
              gp.mandal_id::text AS "mandalId"
       FROM works w
       JOIN ranked_links links ON links.work_id = w.id
       JOIN habitations h ON h.id = links.habitation_id
       JOIN gram_panchayats gp ON gp.id = h.gram_panchayat_id
       WHERE links.position = 1 AND links.action = 'LINK'
       ORDER BY random()
       LIMIT 20`,
    );
    if (works.rows.length < 20) {
      throw new Error(`Found only ${works.rows.length} test works; need at least 20`);
    }
    const workMandals = new Set(works.rows.map((row) => row.mandalId));
    if (workMandals.size < 11) {
      throw new Error(
        `Random 20-work sample covers ${workMandals.size} mandals; need all 11`,
      );
    }

    for (const village of shuffled(villages.rows).slice(0, 20)) {
      const response = await fetch(
        `${testApiUrl}/api/v1/works?gpId=${encodeURIComponent(village.gpId)}&limit=100`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );
      if (![200, 403, 404].includes(response.status)) {
        throw new Error(`Village/GP API probe returned HTTP ${response.status}`);
      }
    }
    for (const work of shuffled(works.rows).slice(0, 20)) {
      const response = await fetch(
        `${testApiUrl}/api/v1/works/${encodeURIComponent(work.workId)}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );
      if (![200, 403, 404].includes(response.status)) {
        throw new Error(`Work API probe returned HTTP ${response.status}`);
      }
    }
    console.log(
      `PASS: 20 villages and 20 works sampled; each sample covers ${villageMandals.size}`
      + ` and ${workMandals.size} mandals respectively.`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
