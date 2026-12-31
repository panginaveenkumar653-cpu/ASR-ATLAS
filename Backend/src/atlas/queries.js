function workRecordValue(filter, linkCondition, column) {
  const conditions = [
    linkCondition,
    `AND (${filter.workScopeSql})`,
    filter.workFiltersSql.replace(/\batlas_fw\b/g, 'atlas_sw'),
  ].filter(Boolean);
  return `(
    SELECT atlas_sw.${column}
    FROM works atlas_sw
    WHERE ${conditions.join(' ')}
    ORDER BY atlas_sw.id DESC
    LIMIT 1
  )`;
}

function recordsCte(filter) {
  const selections = [];
  if (filter.layers.includes('habitations')) {
    selections.push(`
      SELECT 'habitations'::text AS layer, atlas_h.id
      FROM habitations atlas_h
      LEFT JOIN gram_panchayats atlas_gp
        ON atlas_gp.id = atlas_h.gram_panchayat_id
      ${filter.whereByLayer.habitations}`);
  }
  if (filter.layers.includes('roads')) {
    selections.push(`
      SELECT 'roads'::text AS layer, atlas_r.id
      FROM roads atlas_r
      ${filter.whereByLayer.roads}`);
  }
  if (filter.layers.includes('structures')) {
    selections.push(`
      SELECT 'structures'::text AS layer, atlas_a.id
      FROM assets atlas_a
      ${filter.whereByLayer.structures}`);
  }

  const layerJoins = [];
  if (filter.layers.includes('habitations')) {
    const status = workRecordValue(filter, `EXISTS (
      SELECT 1
      FROM work_habitations atlas_sw_wh
      WHERE atlas_sw_wh.work_id = atlas_sw.id
        AND atlas_sw_wh.habitation_id = atlas_h.id
        AND atlas_sw_wh.is_test = false
        AND atlas_sw_wh.action = 'LINK'
    )`, 'app_status');
    const sourceStatus = workRecordValue(filter, `EXISTS (
      SELECT 1
      FROM work_habitations atlas_sw_wh
      WHERE atlas_sw_wh.work_id = atlas_sw.id
        AND atlas_sw_wh.habitation_id = atlas_h.id
        AND atlas_sw_wh.is_test = false
        AND atlas_sw_wh.action = 'LINK'
    )`, 'source_status');
    layerJoins.push(`
      SELECT 'habitations'::text AS layer,
             atlas_h.id AS record_id,
             atlas_h.uuid_id::text AS id,
             atlas_h.app_id,
             atlas_h.source_id,
             atlas_h.name,
             NULL::text AS type,
             ${status} AS status,
             ${sourceStatus} AS "sourceStatus",
             COALESCE(
               (SELECT atlas_ad.access
                FROM habitation_access_decisions atlas_ad
                WHERE atlas_ad.habitation_id = atlas_h.id
                ORDER BY atlas_ad.id DESC LIMIT 1),
               (SELECT atlas_ha.value
                FROM habitation_access atlas_ha
                WHERE atlas_ha.habitation_id = atlas_h.id
                  AND atlas_ha.is_test = false
                ORDER BY atlas_ha.decided_at DESC, atlas_ha.id DESC LIMIT 1)
             ) AS access,
             NULL::boolean AS duplicate,
             atlas_h.geom,
             atlas_gp.name AS gp,
             atlas_m.name AS mandal
      FROM filtered_ids atlas_fi
      JOIN habitations atlas_h
        ON atlas_fi.layer = 'habitations' AND atlas_fi.id = atlas_h.id
      LEFT JOIN gram_panchayats atlas_gp
        ON atlas_gp.id = atlas_h.gram_panchayat_id
      LEFT JOIN mandals atlas_m
        ON atlas_m.id = atlas_gp.mandal_id`);
  }

  if (filter.layers.includes('roads')) {
    const status = workRecordValue(filter, 'atlas_sw.road_id = atlas_r.id', 'app_status');
    const sourceStatus = workRecordValue(filter, 'atlas_sw.road_id = atlas_r.id', 'source_status');
    layerJoins.push(`
      SELECT 'roads'::text AS layer,
             atlas_r.id AS record_id,
             atlas_r.uuid_id::text AS id,
             atlas_r.app_id,
             atlas_r.source_id,
             atlas_r.name,
             atlas_r.road_type AS type,
             ${status} AS status,
             ${sourceStatus} AS "sourceStatus",
             NULL::text AS access,
             atlas_r.duplicate_line AS duplicate,
             atlas_r.geom,
             atlas_gp.name AS gp,
             atlas_m.name AS mandal
      FROM filtered_ids atlas_fi
      JOIN roads atlas_r
        ON atlas_fi.layer = 'roads' AND atlas_fi.id = atlas_r.id
      LEFT JOIN gram_panchayats atlas_gp
        ON atlas_gp.id = atlas_r.gp_id
      LEFT JOIN mandals atlas_m
        ON atlas_m.id = atlas_r.mandal_id`);
  }

  if (filter.layers.includes('structures')) {
    const status = workRecordValue(filter, 'atlas_sw.asset_id = atlas_a.id', 'app_status');
    const sourceStatus = workRecordValue(filter, 'atlas_sw.asset_id = atlas_a.id', 'source_status');
    layerJoins.push(`
      SELECT 'structures'::text AS layer,
             atlas_a.id AS record_id,
             atlas_a.uuid_id::text AS id,
             atlas_a.app_id,
             atlas_a.source_id,
             atlas_a.name,
             atlas_a.asset_type AS type,
             ${status} AS status,
             ${sourceStatus} AS "sourceStatus",
             NULL::text AS access,
             NULL::boolean AS duplicate,
             atlas_a.geom,
             atlas_gp.name AS gp,
             atlas_m.name AS mandal
      FROM filtered_ids atlas_fi
      JOIN assets atlas_a
        ON atlas_fi.layer = 'structures' AND atlas_fi.id = atlas_a.id
      LEFT JOIN gram_panchayats atlas_gp
        ON atlas_gp.id = atlas_a.gp_id
      LEFT JOIN mandals atlas_m
        ON atlas_m.id = atlas_a.mandal_id`);
  }

  return `WITH filtered_ids AS (
    ${selections.join('\nUNION ALL\n')}
  ),
  atlas_records AS (
    ${layerJoins.join('\nUNION ALL\n')}
  )`;
}

const RECORD_COLUMNS = [
  { key: 'id', header: 'ID' },
  { key: 'layer', header: 'Layer' },
  { key: 'name', header: 'Name' },
  { key: 'type', header: 'Type' },
  { key: 'status', header: 'Status' },
  { key: 'sourceStatus', header: 'Source status' },
  { key: 'access', header: 'Access' },
  { key: 'duplicate', header: 'Duplicate line' },
  { key: 'sourceId', header: 'Source ID' },
  { key: 'appId', header: 'App ID' },
  { key: 'gp', header: 'Gram Panchayat' },
  { key: 'mandal', header: 'Mandal' },
  { key: 'mapped', header: 'Mapped' },
];

function recordSelectSql(filter, { includeGeometry = false } = {}) {
  const geometrySelection = includeGeometry
    ? ', CASE WHEN geom IS NULL OR ST_IsEmpty(geom) THEN NULL ELSE ST_AsGeoJSON(geom, 6, 0)::jsonb END AS geometry'
    : '';
  return `SELECT id,
                 layer,
                 name,
                 type,
                 status,
                 "sourceStatus",
                 access,
                 duplicate,
                 source_id AS "sourceId",
                 app_id AS "appId",
                 gp,
                 mandal,
                 (geom IS NOT NULL AND NOT ST_IsEmpty(geom)) AS mapped
                 ${geometrySelection}
          FROM atlas_records`;
}

module.exports = {
  RECORD_COLUMNS,
  recordSelectSql,
  recordsCte,
};
