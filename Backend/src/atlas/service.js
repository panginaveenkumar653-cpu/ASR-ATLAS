const { createHash } = require('node:crypto');
const { Readable } = require('node:stream');
const QueryStream = require('pg-query-stream');
const { z } = require('zod');
const pool = require('../db/pool');
const { HttpError } = require('../errors');
const { scopeFor } = require('../auth/scope-for');
const { createCsv, createCsvRow } = require('../exports/safe-exports');
const { buildFilter } = require('./filters');
const { RECORD_COLUMNS, recordSelectSql, recordsCte } = require('./queries');

function assertSafeCount(value) {
  const count = Number(value);
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new RangeError('Database count exceeds the supported API range');
  }
  return count;
}

function resultCursor(items, total, limit, offset) {
  const nextOffset = offset + items.length;
  return {
    items,
    total,
    nextCursor: nextOffset < total ? String(nextOffset) : null,
  };
}

async function withReadSnapshot(callback) {
  const client = await pool.connect();
  let started = false;
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    started = true;
    const result = await callback(client);
    await client.query('COMMIT');
    started = false;
    return result;
  } catch (error) {
    if (started) await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function getSummaryInSnapshot(filter, client) {
  const result = await client.query(
    `${recordsCte(filter)}
     SELECT count(DISTINCT (layer, record_id))::text AS total,
            count(DISTINCT (layer, record_id)) FILTER (
              WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom)
            )::text AS mapped,
            count(DISTINCT (layer, record_id)) FILTER (
              WHERE geom IS NULL OR ST_IsEmpty(geom)
            )::text AS unmapped
     FROM atlas_records`,
    filter.values,
  );
  const byStatus = await client.query(
    `${recordsCte(filter)}
     SELECT status, count(DISTINCT (layer, record_id))::text AS count
     FROM atlas_records
     GROUP BY status
     ORDER BY status NULLS LAST`,
    filter.values,
  );
  return {
    total: assertSafeCount(result.rows[0].total),
    mapped: assertSafeCount(result.rows[0].mapped),
    unmapped: assertSafeCount(result.rows[0].unmapped),
    byStatus: byStatus.rows.map((row) => ({
      status: row.status,
      count: assertSafeCount(row.count),
    })),
  };
}

async function getAtlasRecords(query, user) {
  const filter = buildFilter(query, user);
  return withReadSnapshot(async (client) => {
    const cte = recordsCte(filter);
    const countResult = await client.query(
      `${cte}
       SELECT count(DISTINCT (layer, record_id))::text AS total
       FROM atlas_records`,
      filter.values,
    );
    const total = assertSafeCount(countResult.rows[0].total);
    const pageValues = [...filter.values, filter.limit, filter.offset];
    const limitPlaceholder = `$${pageValues.length - 1}`;
    const offsetPlaceholder = `$${pageValues.length}`;
    const result = await client.query(
      `${cte}
       ${recordSelectSql(filter)}
       ORDER BY layer, name NULLS LAST, record_id, id
       LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}`,
      pageValues,
    );
    return resultCursor(result.rows, total, filter.limit, filter.offset);
  });
}

async function getAtlasSummary(query, user) {
  const filter = buildFilter(query, user);
  return withReadSnapshot((client) => getSummaryInSnapshot(filter, client));
}

async function mapScopeFingerprint(user, client) {
  const db = client || pool;
  const scope = scopeFor(user);
  let area = null;
  if (user.role === 'EA' || user.role === 'FIELD_OFFICER') {
    const result = await db.query(
      `SELECT atlas_oa.work_id::text AS work_id,
              atlas_oa.role,
              atlas_oa.valid_from,
              atlas_oa.valid_to
       FROM officer_assignments atlas_oa
       WHERE atlas_oa.user_id = $1
         AND atlas_oa.action = 'GRANT'
         AND atlas_oa.role IN ('EA', 'FIELD_OFFICER')
         AND atlas_oa.valid_from <= CURRENT_TIMESTAMP
         AND (atlas_oa.valid_to IS NULL OR atlas_oa.valid_to > CURRENT_TIMESTAMP)
         AND NOT EXISTS (
           SELECT 1
           FROM officer_assignments atlas_newer
           WHERE atlas_newer.work_id = atlas_oa.work_id
             AND atlas_newer.user_id = atlas_oa.user_id
             AND atlas_newer.role = atlas_oa.role
             AND atlas_newer.valid_from <= CURRENT_TIMESTAMP
             AND (atlas_newer.valid_from, atlas_newer.id)
                 > (atlas_oa.valid_from, atlas_oa.id)
         )
       ORDER BY atlas_oa.work_id, atlas_oa.role, atlas_oa.valid_from, atlas_oa.id`,
      [user.id],
    );
    area = result.rows;
  } else if (['AE_AEE', 'APPROVER', 'DEE', 'EE'].includes(user.role)) {
    const result = await db.query(
      `SELECT department_id::text AS department_id,
              mandal_id::text AS mandal_id,
              gp_id::text AS gp_id,
              valid_from,
              valid_to
       FROM jurisdictions
       WHERE user_id = $1
         AND is_test = false
         AND valid_from <= CURRENT_TIMESTAMP
         AND (valid_to IS NULL OR valid_to > CURRENT_TIMESTAMP)
       ORDER BY department_id, mandal_id, gp_id, valid_from, id`,
      [user.id],
    );
    area = result.rows;
  }
  return {
    role: user.role,
    userId: user.id,
    policy: scope.sql,
    area,
  };
}

function mapEtag(features, filter, area) {
  const digest = createHash('sha256')
    .update(JSON.stringify({
      features,
      filters: filter.filters,
      layers: filter.layers,
      area,
    }))
    .digest('hex');
  return `"${digest}"`;
}

async function getAtlasMap(query, user) {
  const filter = buildFilter(query, user);
  return withReadSnapshot(async (client) => {
    const [result, summary, area] = await Promise.all([
      client.query(
      `${recordsCte(filter)}
       ${recordSelectSql(filter, { includeGeometry: true })}
       WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom)
       ORDER BY layer, name NULLS LAST, record_id, id`,
      filter.values,
      ),
      getSummaryInSnapshot(filter, client),
      mapScopeFingerprint(user, client),
    ]);
    const layers = {
      habitations: { type: 'FeatureCollection', features: [] },
      roads: { type: 'FeatureCollection', features: [] },
      structures: { type: 'FeatureCollection', features: [] },
    };

    for (const row of result.rows) {
      layers[row.layer].features.push({
        type: 'Feature',
        geometry: row.geometry,
        properties: {
          id: row.id,
          name: row.name,
          type: row.type,
          status: row.status,
          access: row.access,
          duplicate: row.duplicate,
        },
      });
    }

    const data = {
      layers,
      total: summary.total,
      mapped: summary.mapped,
      unmapped: summary.unmapped,
    };
    return { data, etag: mapEtag(data, filter, area) };
  });
}

const searchTermSchema = z.string().trim().min(1).max(100);

function escapeLike(value) {
  return value.replace(/[\\%_]/g, '\\$&');
}

function makeSearchQuery(query, user) {
  const parsedTerm = searchTermSchema.safeParse(query.q);
  if (!parsedTerm.success) {
    throw new HttpError(400, `q: ${parsedTerm.error.issues[0].message}`);
  }
  const q = parsedTerm.data;
  const { q: _ignored, ...rawFilters } = query;
  const filter = buildFilter(rawFilters, user);
  const values = [...filter.values];
  const scope = scopeFor(user, {
    workAlias: 'atlas_sw',
    parameterIndex: values.length + 1,
  });
  values.push(...scope.values);
  const queryPlaceholder = `$${values.push(q)}`;
  const prefixPlaceholder = `$${values.push(`${escapeLike(q)}%`)}`;
  const containsPlaceholder = `$${values.push(`%${escapeLike(q)}%`)}`;
  const workFiltersSql = filter.workFiltersSql.replace(/\batlas_fw\b/g, 'atlas_sw');

  const sql = `
    ${recordsCte(filter)},
    search_matches AS (
      SELECT CASE layer
               WHEN 'habitations' THEN 'village'
               WHEN 'roads' THEN 'road'
               ELSE 'building'
             END AS kind,
             name,
             gp,
             mandal,
             source_id,
             record_id AS source_rank,
             name AS match_name,
             app_id AS match_app_id
      FROM atlas_records
      WHERE name ILIKE ${containsPlaceholder} ESCAPE E'\\\\'
         OR source_id ILIKE ${containsPlaceholder} ESCAPE E'\\\\'
         OR app_id ILIKE ${containsPlaceholder} ESCAPE E'\\\\'
      UNION ALL
      SELECT 'work'::text, atlas_sw.name,
             COALESCE(atlas_link.gp, atlas_wgp.name),
             COALESCE(atlas_link.mandal, atlas_wm.name),
             atlas_sw.source_id, atlas_sw.id, atlas_sw.name, atlas_sw.app_id
      FROM works atlas_sw
      LEFT JOIN roads atlas_wr ON atlas_wr.id = atlas_sw.road_id
      LEFT JOIN assets atlas_wa ON atlas_wa.id = atlas_sw.asset_id
      LEFT JOIN LATERAL (
        SELECT atlas_lgp.name AS gp, atlas_lm.name AS mandal
        FROM work_habitations atlas_wh
        JOIN habitations atlas_lh ON atlas_lh.id = atlas_wh.habitation_id
        LEFT JOIN gram_panchayats atlas_lgp ON atlas_lgp.id = atlas_lh.gram_panchayat_id
        LEFT JOIN mandals atlas_lm ON atlas_lm.id = atlas_lgp.mandal_id
        WHERE atlas_wh.work_id = atlas_sw.id
          AND atlas_wh.action = 'LINK'
          AND atlas_wh.is_test = false
        ORDER BY atlas_wh.habitation_id
        LIMIT 1
      ) atlas_link ON true
      LEFT JOIN gram_panchayats atlas_wgp
        ON atlas_wgp.id = COALESCE(atlas_wr.gp_id, atlas_wa.gp_id)
      LEFT JOIN mandals atlas_wm
        ON atlas_wm.id = COALESCE(atlas_wr.mandal_id, atlas_wa.mandal_id)
      WHERE (
        atlas_sw.name ILIKE ${containsPlaceholder} ESCAPE E'\\\\'
        OR atlas_sw.work_number ILIKE ${containsPlaceholder} ESCAPE E'\\\\'
        OR atlas_sw.source_id ILIKE ${containsPlaceholder} ESCAPE E'\\\\'
        OR atlas_sw.app_id ILIKE ${containsPlaceholder} ESCAPE E'\\\\'
      )
        AND (${scope.sql})
        ${workFiltersSql}
        AND EXISTS (
          SELECT 1
          FROM filtered_ids atlas_search_fi
          WHERE (atlas_search_fi.layer = 'roads'
                 AND atlas_search_fi.id = atlas_sw.road_id)
             OR (atlas_search_fi.layer = 'structures'
                 AND atlas_search_fi.id = atlas_sw.asset_id)
             OR (atlas_search_fi.layer = 'habitations'
                 AND EXISTS (
                   SELECT 1 FROM work_habitations atlas_search_wh
                   WHERE atlas_search_wh.work_id = atlas_sw.id
                     AND atlas_search_wh.habitation_id = atlas_search_fi.id
                     AND atlas_search_wh.action = 'LINK'
                     AND atlas_search_wh.is_test = false
                 ))
        )
    )
    SELECT kind, name, gp, mandal, source_id AS "sourceId", source_rank,
           count(*) OVER ()::text AS total_count,
           match_name,
           match_app_id
    FROM search_matches
    ORDER BY
      CASE
        WHEN lower(COALESCE(name, '')) = lower(${queryPlaceholder})
          OR lower(COALESCE(source_id, '')) = lower(${queryPlaceholder})
          OR lower(COALESCE(match_app_id, '')) = lower(${queryPlaceholder}) THEN 0
        WHEN COALESCE(name, '') ILIKE ${prefixPlaceholder} ESCAPE E'\\\\'
          OR COALESCE(source_id, '') ILIKE ${prefixPlaceholder} ESCAPE E'\\\\'
          OR COALESCE(match_app_id, '') ILIKE ${prefixPlaceholder} ESCAPE E'\\\\' THEN 1
        ELSE 2
      END,
      GREATEST(
        similarity(COALESCE(match_name, ''), ${queryPlaceholder}),
        similarity(COALESCE(match_app_id, ''), ${queryPlaceholder}),
        similarity(COALESCE(source_id, ''), ${queryPlaceholder})
      ) DESC,
      name NULLS LAST,
      kind,
      source_rank
    LIMIT 20`;
  return { sql, values };
}

async function searchAtlas(query, user) {
  const search = makeSearchQuery(query, user);
  const result = await pool.query(search.sql, search.values);
  return {
    items: result.rows.map(({ kind, name, gp, mandal, sourceId }) => ({
      kind,
      name,
      gp,
      mandal,
      sourceId,
    })),
    total: result.rows.length ? assertSafeCount(result.rows[0].total_count) : 0,
    nextCursor: null,
  };
}

async function exportAtlasRecords(query, user) {
  const filter = buildFilter(query, user);
  const snapshot = await withReadSnapshot(async (client) => {
    const cte = recordsCte(filter);
    const countResult = await client.query(
      `${cte}
       SELECT count(DISTINCT (layer, record_id))::text AS total
       FROM atlas_records`,
      filter.values,
    );
    const total = assertSafeCount(countResult.rows[0].total);
    const result = await client.query(
      `${cte}
       ${recordSelectSql(filter)}
       ORDER BY layer, name NULLS LAST, record_id, id`,
      filter.values,
    );
    const release = await client.query(
      `SELECT release_version AS "releaseVersion",
              cut_off_date::text AS "cutOffDate"
       FROM import_batches
       WHERE status = 'completed'
       ORDER BY completed_at DESC NULLS LAST, id DESC
       LIMIT 1`,
    );
    return { result, total, release };
  });
  const { result, total, release } = snapshot;
  const metadata = [
    ['Filters', JSON.stringify(Object.fromEntries(
      Object.entries(filter.filters).filter(([name]) => (
        !['limit', 'offset'].includes(name)
      )),
    ))],
    ['Total', String(total)],
  ];
  metadata.push(
    ['Release version', release.rows[0]?.releaseVersion ?? null],
    ['Cut-off date', release.rows[0]?.cutOffDate ?? null],
    ['Export time (UTC)', new Date().toISOString()],
  );
  const csv = createCsv(result.rows, RECORD_COLUMNS, {
    bom: true,
    metadata,
    nullLabel: 'Not recorded',
  });
  return {
    csv,
    total,
    rowCount: result.rows.length,
    filters: filter.filters,
  };
}

async function openAtlasCsvStream(query, user) {
  const filter = buildFilter(query, user);
  const client = await pool.connect();
  let transactionOpen = false;
  let cleanupPromise = null;
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    transactionOpen = true;
    const cte = recordsCte(filter);
    const countResult = await client.query(
      `${cte}
       SELECT count(DISTINCT (layer, record_id))::text AS total
       FROM atlas_records`,
      filter.values,
    );
    const total = assertSafeCount(countResult.rows[0].total);
    const release = await client.query(
      `SELECT release_version AS "releaseVersion",
              cut_off_date::text AS "cutOffDate"
       FROM import_batches
       WHERE status = 'completed'
       ORDER BY completed_at DESC NULLS LAST, id DESC
       LIMIT 1`,
    );
    const metadata = [
      ['Filters', JSON.stringify(Object.fromEntries(
        Object.entries(filter.filters).filter(([name]) => (
          !['limit', 'offset'].includes(name)
        )),
      ))],
      ['Total', String(total)],
      ['Release version', release.rows[0]?.releaseVersion ?? null],
      ['Cut-off date', release.rows[0]?.cutOffDate ?? null],
      ['Export time (UTC)', new Date().toISOString()],
    ];
    const prefix = createCsv([], RECORD_COLUMNS, {
      bom: true,
      metadata,
      nullLabel: 'Not recorded',
    });
    const rows = client.query(new QueryStream(
      `${cte}
       ${recordSelectSql(filter)}
       ORDER BY layer, name NULLS LAST, record_id, id`,
      filter.values,
      { batchSize: 500 },
    ));

    const finish = (commit) => {
      if (!cleanupPromise) {
        cleanupPromise = (async () => {
          try {
            if (transactionOpen) {
              await client.query(commit ? 'COMMIT' : 'ROLLBACK');
              transactionOpen = false;
            }
          } finally {
            client.release();
          }
        })();
      }
      return cleanupPromise;
    };

    const content = async function* generateCsv() {
      try {
        yield `${prefix}\r\n`;
        for await (const row of rows) {
          yield `${createCsvRow(row, RECORD_COLUMNS, { nullLabel: 'Not recorded' })}\r\n`;
        }
        await finish(true);
      } finally {
        rows.destroy();
        await finish(false);
      }
    };
    const stream = Readable.from(content());
    return {
      stream,
      total,
      filters: filter.filters,
      cancel: async () => {
        rows.destroy();
        await finish(false);
      },
    };
  } catch (error) {
    try {
      if (transactionOpen) {
        await client.query('ROLLBACK');
        transactionOpen = false;
      }
    } finally {
      client.release();
    }
    throw error;
  }
}

async function getAtlasFilters(user) {
  const scope = scopeFor(user, { workAlias: 'atlas_fw', parameterIndex: 1 });
  const workValues = scope.values;
  const workWhere = `WHERE ${scope.sql}`;
  const includeValues = (rows) => rows.map((row) => ({
    id: row.id === null ? 'not_recorded' : String(row.id),
    name: row.name === null ? 'Not recorded' : row.name,
  }));
  const [
    mandals,
    gps,
    departments,
    workTypes,
    grants,
    contractors,
    years,
    statuses,
    officers,
    access,
  ] = await Promise.all([
    pool.query('SELECT id::text AS id, name FROM mandals ORDER BY name NULLS LAST, id'),
    pool.query('SELECT id::text AS id, name FROM gram_panchayats ORDER BY name NULLS LAST, id'),
    pool.query(
      `SELECT DISTINCT atlas_fw.department_id::text AS id, atlas_d.name
       FROM works atlas_fw
       LEFT JOIN departments atlas_d ON atlas_d.id = atlas_fw.department_id
       ${workWhere}
       ORDER BY name NULLS LAST, id`,
      workValues,
    ),
    pool.query(
      `SELECT DISTINCT atlas_fw.work_type_id::text AS id, atlas_wt.name
       FROM works atlas_fw
       LEFT JOIN work_types atlas_wt ON atlas_wt.id = atlas_fw.work_type_id
       ${workWhere}
       ORDER BY name NULLS LAST, id`,
      workValues,
    ),
    pool.query(
      `SELECT DISTINCT atlas_fw.grant_id::text AS id, atlas_g.name
       FROM works atlas_fw
       LEFT JOIN grants atlas_g ON atlas_g.id = atlas_fw.grant_id
       ${workWhere}
       ORDER BY name NULLS LAST, id`,
      workValues,
    ),
    pool.query(
      `SELECT DISTINCT atlas_fw.contractor_id::text AS id, atlas_c.name
       FROM works atlas_fw
       LEFT JOIN contractors atlas_c ON atlas_c.id = atlas_fw.contractor_id
       ${workWhere}
       ORDER BY name NULLS LAST, id`,
      workValues,
    ),
    pool.query(
      `SELECT DISTINCT atlas_fw.work_year::text AS id,
              atlas_fw.work_year::text AS name
       FROM works atlas_fw
       ${workWhere}
       ORDER BY name DESC NULLS LAST`,
      workValues,
    ),
    pool.query(
      `SELECT DISTINCT atlas_fw.app_status AS id, atlas_fw.app_status AS name
       FROM works atlas_fw
       ${workWhere}
       ORDER BY name NULLS LAST`,
      workValues,
    ),
    pool.query(
      `SELECT DISTINCT atlas_oa.user_id::text AS id, atlas_u.full_name AS name
       FROM works atlas_fw
       JOIN officer_assignments atlas_oa
         ON atlas_oa.work_id = atlas_fw.id AND atlas_oa.action = 'GRANT'
       JOIN users atlas_u ON atlas_u.id = atlas_oa.user_id AND atlas_u.is_active = true
       ${workWhere}
       AND atlas_oa.valid_from <= CURRENT_TIMESTAMP
       AND (atlas_oa.valid_to IS NULL OR atlas_oa.valid_to > CURRENT_TIMESTAMP)
       AND NOT EXISTS (
         SELECT 1 FROM officer_assignments atlas_newer_oa
         WHERE atlas_newer_oa.work_id = atlas_oa.work_id
           AND atlas_newer_oa.user_id = atlas_oa.user_id
           AND atlas_newer_oa.role = atlas_oa.role
           AND atlas_newer_oa.valid_from <= CURRENT_TIMESTAMP
           AND (atlas_newer_oa.valid_from, atlas_newer_oa.id)
               > (atlas_oa.valid_from, atlas_oa.id)
       )
       ORDER BY name, id`,
      workValues,
    ),
    pool.query(
      `SELECT DISTINCT id, name
       FROM (
         SELECT value AS id, value AS name
         FROM habitation_access
         WHERE is_test = false
         UNION
         SELECT access AS id, access AS name
         FROM habitation_access_decisions
       ) atlas_access_options
       ORDER BY id`,
    ),
  ]);
  return {
    mandals: includeValues(mandals.rows),
    gramPanchayats: includeValues(gps.rows),
    departments: includeValues(departments.rows),
    workTypes: includeValues(workTypes.rows),
    grants: includeValues(grants.rows),
    contractors: includeValues(contractors.rows),
    years: includeValues(years.rows),
    statuses: includeValues(statuses.rows),
    officers: includeValues(officers.rows),
    access: includeValues(access.rows),
    layers: ['habitations', 'roads', 'structures'],
    missingValue: { id: 'not_recorded', name: 'Not recorded' },
  };
}

async function getAtlasRelease() {
  const result = await pool.query(
    `SELECT release_version AS "releaseVersion",
            cut_off_date::text AS "cutOffDate"
     FROM import_batches
     WHERE status = 'completed'
     ORDER BY completed_at DESC NULLS LAST, id DESC
     LIMIT 1`,
  );
  return result.rows[0] || { releaseVersion: null, cutOffDate: null };
}

module.exports = {
  exportAtlasRecords,
  getAtlasFilters,
  getAtlasMap,
  getAtlasRecords,
  getAtlasRelease,
  getAtlasSummary,
  makeSearchQuery,
  openAtlasCsvStream,
  searchAtlas,
};
