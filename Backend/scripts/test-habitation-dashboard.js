require('dotenv').config();
const { z } = require('zod');

if (!process.env.ATLAS_POSTGIS_TEST_URL) {
  throw new Error('ATLAS_POSTGIS_TEST_URL must point to an isolated PostGIS test database');
}
process.env.DATABASE_URL = process.env.ATLAS_POSTGIS_TEST_URL;

const pool = require('../src/db/pool');
const { getHabitationNearby } = require('../src/habitations/service');

function expectedStatusCounts(works) {
  const counts = new Map();
  for (const work of works) {
    const key = work.status === null ? '\u0000' : work.status;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([key, count]) => ({
      status: key === '\u0000' ? null : key,
      count,
    }))
    .sort((left, right) => {
      if (left.status === null) return 1;
      if (right.status === null) return -1;
      return left.status.localeCompare(right.status);
    });
}

async function main() {
  const userId = z.string().regex(/^[1-9]\d{0,18}$/).safeParse(
    process.env.ATLAS_TEST_USER_ID,
  );
  if (!userId.success) {
    throw new Error('ATLAS_TEST_USER_ID must identify an active district-officer test account');
  }
  const account = await pool.query(
    `SELECT atlas_u.id::text AS id, atlas_r.code AS role
     FROM users atlas_u
     JOIN roles atlas_r ON atlas_r.id = atlas_u.role_id
     WHERE atlas_u.id = $1 AND atlas_u.is_active = true`,
    [userId.data],
  );
  if (account.rowCount !== 1 || account.rows[0].role !== 'DISTRICT_OFFICER') {
    throw new Error('ATLAS_TEST_USER_ID must identify an active district officer');
  }

  const postgis = await pool.query('SELECT postgis_full_version()');
  if (!postgis.rowCount) throw new Error('PostGIS is unavailable');

  const habitations = await pool.query(
    `SELECT id::text AS id
     FROM habitations
     WHERE is_test = false
     ORDER BY random()
     LIMIT 20`,
  );
  if (habitations.rowCount !== 20) {
    throw new Error('The isolated database must contain at least 20 official habitations');
  }

  const user = account.rows[0];
  let tested = 0;
  for (const habitation of habitations.rows) {
    for (const km of [1, 3, 5, 10]) {
      const result = await getHabitationNearby(habitation.id, km, user);
      const expected = expectedStatusCounts(result.works);
      if (JSON.stringify(expected) !== JSON.stringify(result.statusCounts)) {
        throw new Error(`Status counts differ from the works list for radius ${km} km`);
      }
      const ids = result.works.map((work) => work.id);
      if (new Set(ids).size !== ids.length) {
        throw new Error(`A work was repeated for radius ${km} km`);
      }
      if (result.works.some((work) => work.link === 'nearby'
        && (work.distanceMeters === null || work.distanceMeters > km * 1000))) {
        throw new Error(`An unlinked work is outside the ${km} km radius`);
      }
      tested += 1;
    }
  }

  process.stdout.write(
    `PASS: ${tested} live habitation/radius responses have exact status counts and unique works.\n`,
  );
}

main()
  .catch(() => {
    process.stderr.write('Habitation dashboard PostGIS verification failed.\n');
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
