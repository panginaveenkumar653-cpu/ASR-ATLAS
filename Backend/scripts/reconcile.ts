import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { z } from 'zod';
import { Pool } from 'pg';

const totalSchema = z.object({
  mandals: z.number().int().nonnegative().optional(),
  gram_panchayats: z.number().int().nonnegative().optional(),
  habitations: z.number().int().nonnegative().optional(),
  suspected_no_road: z.number().int().nonnegative().optional(),
  roads: z.number().int().nonnegative().optional(),
  structures: z.number().int().nonnegative().optional(),
  works_in_progress: z.number().int().nonnegative().optional(),
  works_halted_or_stopped: z.number().int().nonnegative().optional(),
  works_not_grounded: z.number().int().nonnegative().optional(),
});

const mandalSchema = z.object({
  mandalAppId: z.string().min(1),
  expected: z.object({
    habitations: z.number().int().nonnegative().optional(),
    roads: z.number().int().nonnegative().optional(),
    structures: z.number().int().nonnegative().optional(),
    works_in_progress: z.number().int().nonnegative().optional(),
    works_halted_or_stopped: z.number().int().nonnegative().optional(),
    works_not_grounded: z.number().int().nonnegative().optional(),
  }),
  appIds: z.array(z.string()).optional(),
});

const manifestSchema = z.object({
  releaseVersion: z.string().min(1),
  cutOffDate: z.string().date(),
  sha256: z.record(z.string(), z.string()),
  expectedTotals: totalSchema,
  byMandal: z.array(mandalSchema).optional(),
  appIdsByCheck: z.record(z.string(), z.array(z.string())).optional(),
});

type ReconciliationRow = {
  check: string;
  scope: string;
  expected: number | null;
  actual: number | null;
  difference: number | null;
  status: 'PASS' | 'FAIL';
  appIds: string[];
};

async function countOfficial(
  pool: Pool,
  check: string,
  mandalAppId?: string,
): Promise<{ total: number; appIds: string[] }> {
  let sql: string;
  let values: unknown[] = [];
  if (mandalAppId) {
    values = [mandalAppId];
  }

  if (check === 'mandals') {
    sql = 'SELECT count(*)::text AS count, array_agg(app_id::text) AS ids FROM mandals';
  } else if (check === 'gram_panchayats') {
    sql = `SELECT count(*)::text AS count,
                  array_agg(COALESCE(gp.source_id, gp.uuid_id::text, gp.id::text)) AS ids
           FROM gram_panchayats gp`;
  } else if (check === 'habitations') {
    sql = mandalAppId
      ? `SELECT count(*)::text AS count,
                array_agg(COALESCE(h.source_id, h.uuid_id::text, h.id::text)) AS ids
         FROM habitations h
         JOIN gram_panchayats gp ON gp.id = h.gram_panchayat_id
         WHERE h.is_test = false
           AND gp.app_id = $1`
      : `SELECT count(*)::text AS count,
                array_agg(COALESCE(h.source_id, h.uuid_id::text, h.id::text)) AS ids
         FROM habitations h
         WHERE h.is_test = false`;
  } else if (check === 'suspected_no_road') {
    sql = mandalAppId
      ? `SELECT count(DISTINCT ha.habitation_id)::text AS count,
                array_agg(DISTINCT COALESCE(h.source_id, h.uuid_id::text, h.id::text)) AS ids
         FROM habitation_access ha
         JOIN habitations h ON h.id = ha.habitation_id
         JOIN gram_panchayats gp ON gp.id = h.gram_panchayat_id
         WHERE ha.is_test = false
           AND ha.value = 'Suspected unconnected'
           AND gp.app_id = $1`
      : `SELECT count(DISTINCT ha.habitation_id)::text AS count,
                array_agg(DISTINCT COALESCE(h.source_id, h.uuid_id::text, h.id::text)) AS ids
         FROM habitation_access ha
         JOIN habitations h ON h.id = ha.habitation_id
         WHERE ha.is_test = false
           AND ha.value = 'Suspected unconnected'`;
  } else if (check === 'roads') {
    sql = mandalAppId
      ? `SELECT count(*)::text AS count,
                array_agg(COALESCE(r.source_id, r.uuid_id::text, r.id::text)) AS ids
         FROM roads r
         JOIN mandals m ON m.id = r.mandal_id
         WHERE r.is_test = false
           AND m.app_id = $1`
      : `SELECT count(*)::text AS count,
                array_agg(COALESCE(r.source_id, r.uuid_id::text, r.id::text)) AS ids
         FROM roads r
         WHERE r.is_test = false`;
  } else if (check === 'structures') {
    sql = mandalAppId
      ? `SELECT count(*)::text AS count,
                array_agg(COALESCE(a.source_id, a.uuid_id::text, a.id::text)) AS ids
         FROM assets a
         JOIN mandals m ON m.id = a.mandal_id
         WHERE a.is_test = false
           AND m.app_id = $1`
      : `SELECT count(*)::text AS count,
                array_agg(COALESCE(a.source_id, a.uuid_id::text, a.id::text)) AS ids
         FROM assets a
         WHERE a.is_test = false`;
  } else if (check === 'works_in_progress') {
    sql = mandalAppId
      ? `SELECT count(DISTINCT w.id)::text AS count,
                array_agg(DISTINCT COALESCE(w.source_id, w.uuid_id::text, w.id::text)) AS ids
         FROM works w
         JOIN work_habitations wh ON wh.work_id = w.id
         JOIN habitations h ON h.id = wh.habitation_id
         JOIN gram_panchayats gp ON gp.id = h.gram_panchayat_id
         WHERE w.is_test = false
           AND EXISTS (
             SELECT 1 FROM status_map sm
             WHERE sm.source_text IS NOT DISTINCT FROM w.source_status
               AND sm.app_status = 'In progress'
           )
           AND gp.app_id = $1`
      : `SELECT count(*)::text AS count,
                array_agg(COALESCE(w.source_id, w.uuid_id::text, w.id::text)) AS ids
         FROM works w
         WHERE w.is_test = false
           AND EXISTS (
             SELECT 1 FROM status_map sm
             WHERE sm.source_text IS NOT DISTINCT FROM w.source_status
               AND sm.app_status = 'In progress'
           )`;
  } else if (check === 'works_halted_or_stopped') {
    sql = mandalAppId
      ? `SELECT count(DISTINCT w.id)::text AS count,
                array_agg(DISTINCT COALESCE(w.source_id, w.uuid_id::text, w.id::text)) AS ids
         FROM works w
         JOIN work_habitations wh ON wh.work_id = w.id
         JOIN habitations h ON h.id = wh.habitation_id
         JOIN gram_panchayats gp ON gp.id = h.gram_panchayat_id
         WHERE w.is_test = false
           AND EXISTS (
             SELECT 1 FROM status_map sm
             WHERE sm.source_text IS NOT DISTINCT FROM w.source_status
               AND sm.app_status = 'Halted'
           )
           AND gp.app_id = $1`
      : `SELECT count(*)::text AS count,
                array_agg(COALESCE(w.source_id, w.uuid_id::text, w.id::text)) AS ids
         FROM works w
         WHERE w.is_test = false
           AND EXISTS (
             SELECT 1 FROM status_map sm
             WHERE sm.source_text IS NOT DISTINCT FROM w.source_status
               AND sm.app_status = 'Halted'
           )`;
  } else if (check === 'works_not_grounded') {
    sql = mandalAppId
      ? `SELECT count(DISTINCT w.id)::text AS count,
                array_agg(DISTINCT COALESCE(w.source_id, w.uuid_id::text, w.id::text)) AS ids
         FROM works w
         JOIN work_habitations wh ON wh.work_id = w.id
         JOIN habitations h ON h.id = wh.habitation_id
         JOIN gram_panchayats gp ON gp.id = h.gram_panchayat_id
         WHERE w.is_test = false
           AND w.source_status = 'Not grounded'
           AND gp.app_id = $1`
      : `SELECT count(*)::text AS count,
                array_agg(COALESCE(w.source_id, w.uuid_id::text, w.id::text)) AS ids
         FROM works w
         WHERE w.is_test = false
           AND w.source_status = 'Not grounded'`;
  } else {
    throw new Error(`Unsupported reconciliation check: ${check}`);
  }

  const result = await pool.query(sql, values);
  const row = result.rows[0];
  const ids = row.ids
    ? (row.ids as unknown[]).filter((value): value is string => typeof value === 'string')
    : [];
  return {
    total: Number(row.count),
    appIds: [...new Set(ids)].sort(),
  };
}

function usage(): string {
  return 'Usage: npm run reconcile -- <manifest.json> <output.json> [output.csv]';
}

async function main(): Promise<void> {
  const manifestArg = process.argv[2];
  const outputJsonArg = process.argv[3];
  const outputCsvArg = process.argv[4];
  if (!manifestArg || !outputJsonArg) {
    throw new Error(usage());
  }
  const manifestText = await fs.readFile(path.resolve(manifestArg), 'utf8');
  const manifest = manifestSchema.parse(JSON.parse(manifestText) as unknown);
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('Missing required setting: DATABASE_URL');
  }
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: process.env.PGSSL === 'true' ? true : undefined,
  });

  const rows: ReconciliationRow[] = [];
  try {
    for (const [check, expected] of Object.entries(manifest.expectedTotals)) {
      if (expected === undefined) {
        continue;
      }
      const actual = await countOfficial(pool, check);
      const difference = actual.total - expected;
      const expectedIds = manifest.appIdsByCheck?.[check];
      let appIds = actual.appIds;
      if (expectedIds) {
        appIds = [
          ...actual.appIds.filter((appId) => !new Set(expectedIds).has(appId)),
        ];
      }
      rows.push({
        check,
        scope: 'total',
        expected,
        actual: actual.total,
        difference,
        status: difference === 0 ? 'PASS' : 'FAIL',
        appIds,
      });
    }

    for (const mandal of manifest.byMandal || []) {
      for (const [check, expected] of Object.entries(mandal.expected)) {
        if (expected === undefined) {
          continue;
        }
        const actual = await countOfficial(pool, check, mandal.mandalAppId);
        const difference = actual.total - expected;
        rows.push({
          check,
          scope: `mandal:${mandal.mandalAppId}`,
          expected,
          actual: actual.total,
          difference,
          status: difference === 0 ? 'PASS' : 'FAIL',
          appIds: [...new Set([
            ...actual.appIds.filter((appId) => !new Set(mandal.appIds || []).has(appId)),
            ...((difference < 0 ? mandal.appIds : []) || []),
          ])].sort(),
        });
      }
    }
  } finally {
    await pool.end();
  }

  const report = {
    releaseVersion: manifest.releaseVersion,
    cutOffDate: manifest.cutOffDate,
    sha256: manifest.sha256,
    rows,
  };
  const jsonOutput = path.resolve(outputJsonArg);
  await fs.mkdir(path.dirname(jsonOutput), { recursive: true });
  await fs.writeFile(jsonOutput, `${JSON.stringify(report, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });

  if (outputCsvArg) {
    const csvOutput = path.resolve(outputCsvArg);
    await fs.mkdir(path.dirname(csvOutput), { recursive: true });
    const escape = (value: unknown): string => {
      const text = value === null || value === undefined ? '' : String(value);
      return `"${text.replace(/"/g, '""')}"`;
    };
    const header = [
      'check',
      'scope',
      'expected',
      'actual',
      'difference',
      'status',
      'app_ids',
    ].map(escape).join(',');
    const lines = rows.map((row) => [
      row.check,
      row.scope,
      row.expected,
      row.actual,
      row.difference,
      row.status,
      row.appIds.join(';'),
    ].map(escape).join(','));
    await fs.writeFile(csvOutput, [header, ...lines].join('\r\n'), {
      encoding: 'utf8',
      mode: 0o600,
    });
  }

  for (const row of rows) {
    process.stdout.write(
      `${row.status}\t${row.scope}\t${row.check}\texpected=${row.expected ?? 'null'}\t`
      + `actual=${row.actual ?? 'null'}\tdifference=${row.difference ?? 'null'}\t`
      + `app_ids=${row.appIds.join(';') || 'none'}\n`,
    );
  }
  if (rows.some((row) => row.status === 'FAIL')) {
    process.exitCode = 2;
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Reconciliation failed';
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
