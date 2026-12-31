require('dotenv').config();
const { randomInt } = require('node:crypto');
const { z } = require('zod');

if (!process.env.ATLAS_POSTGIS_TEST_URL) {
  throw new Error('ATLAS_POSTGIS_TEST_URL must point to an isolated PostGIS test database');
}
process.env.DATABASE_URL = process.env.ATLAS_POSTGIS_TEST_URL;

const pool = require('../src/db/pool');
const {
  exportAtlasRecords,
  getAtlasFilters,
  getAtlasMap,
  getAtlasRecords,
  getAtlasSummary,
} = require('../src/atlas/service');

function choose(values) {
  return values.length ? values[randomInt(values.length)] : undefined;
}

function maybeSet(target, key, values) {
  if (values.length && randomInt(2) === 1) {
    target[key] = choose(values);
  }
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
  const user = account.rows[0];
  const options = await getAtlasFilters(user);
  const layers = ['all', ...options.layers];

  for (let iteration = 0; iteration < 50; iteration += 1) {
    const filter = { layer: choose(layers) };
    maybeSet(filter, 'mandalId', options.mandals.map((option) => option.id));
    maybeSet(filter, 'gpId', options.gramPanchayats.map((option) => option.id));
    maybeSet(filter, 'departmentId', options.departments.map((option) => option.id));
    maybeSet(filter, 'workTypeId', options.workTypes.map((option) => option.id));
    maybeSet(filter, 'grantId', options.grants.map((option) => option.id));
    maybeSet(filter, 'year', options.years.map((option) => option.id));
    maybeSet(filter, 'contractorId', options.contractors.map((option) => option.id));
    maybeSet(filter, 'officerId', options.officers.map((option) => option.id));
    maybeSet(filter, 'status', options.statuses.map((option) => option.id));
    maybeSet(filter, 'access', options.access.map((option) => option.id));
    if (randomInt(3) === 0) {
      filter.no_linked_work = randomInt(2) === 0 ? 'true' : 'false';
    }
    if (randomInt(4) === 0) {
      filter.layer = 'roads';
      filter.no_road_work = randomInt(2) === 0 ? 'true' : 'false';
    }

    const [summary, records, exported, map] = await Promise.all([
      getAtlasSummary(filter, user),
      getAtlasRecords({ ...filter, limit: '1' }, user),
      exportAtlasRecords(filter, user),
      getAtlasMap(filter, user),
    ]);
    const checks = [
      summary.total === records.total,
      records.total === exported.total,
      exported.total === exported.rowCount,
      summary.total === summary.mapped + summary.unmapped,
      summary.total === map.data.total,
      map.data.mapped === summary.mapped,
      map.data.unmapped === summary.unmapped,
    ];
    if (checks.some((check) => !check)) {
      throw new Error(`Atlas consistency check failed at combination ${iteration + 1}`);
    }
  }

  process.stdout.write('PASS: 50 live PostGIS filter combinations agree across list, map, summary, and export.\n');
}

main()
  .catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
