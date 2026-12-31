const { z } = require('zod');
const { HttpError } = require('../errors');
const { scopeFor } = require('../auth/scope-for');

const MAX_BIGINT = 9223372036854775807n;
const notRecordedOrId = z.string()
  .refine((value) => value === 'not_recorded'
    || (/^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= MAX_BIGINT));
const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true');

const atlasQuerySchema = z.object({
  mandalId: notRecordedOrId.optional(),
  gpId: notRecordedOrId.optional(),
  departmentId: notRecordedOrId.optional(),
  workTypeId: notRecordedOrId.optional(),
  grantId: notRecordedOrId.optional(),
  year: z.string().regex(/^(?:\d{4}|not_recorded)$/).optional(),
  contractorId: notRecordedOrId.optional(),
  officerId: notRecordedOrId.optional(),
  status: z.string().trim().min(1).max(100).optional(),
  access: z.enum([
    'Connected',
    'Suspected unconnected',
    'Confirmed unconnected',
    'Unknown',
    'not_recorded',
  ]).optional(),
  layer: z.enum(['all', 'habitations', 'roads', 'structures']).optional(),
  no_linked_work: booleanQuery.optional(),
  no_road_work: booleanQuery.optional(),
  includeTest: booleanQuery.optional(),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).optional(),
  offset: z.string().regex(/^\d{1,9}$/).optional(),
}).strict();

const WORK_FILTERS = [
  ['departmentId', 'department_id'],
  ['workTypeId', 'work_type_id'],
  ['grantId', 'grant_id'],
  ['year', 'work_year'],
  ['contractorId', 'contractor_id'],
  ['status', 'app_status'],
];

function appendValue(values, value) {
  values.push(value);
  return `$${values.length}`;
}

function nullableEquality(values, column, value) {
  if (value === 'not_recorded') {
    return `${column} IS NULL`;
  }
  const placeholder = appendValue(values, value);
  return `${column} = ${placeholder}`;
}

function workLinkSql(layer, recordAlias, workAlias) {
  if (layer === 'habitations') {
    return `EXISTS (
      SELECT 1
      FROM work_habitations atlas_wh
      WHERE atlas_wh.habitation_id = ${recordAlias}.id
        AND atlas_wh.is_test = false
        AND atlas_wh.action = 'LINK'
        AND atlas_wh.work_id = ${workAlias}.id
    )`;
  }
  if (layer === 'roads') {
    return `${workAlias}.road_id = ${recordAlias}.id`;
  }
  return `${workAlias}.asset_id = ${recordAlias}.id`;
}

function buildFilter(query, user) {
  const parsed = atlasQuerySchema.safeParse(query);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new HttpError(400, `${issue.path.join('.') || 'query'}: ${issue.message}`);
  }

  const filters = parsed.data;
  if (filters.includeTest && user.role !== 'ADMIN') {
    throw new HttpError(403, 'Only an admin can include test records');
  }
  if (filters.no_road_work !== undefined && filters.layer !== 'roads') {
    throw new HttpError(400, 'no_road_work requires layer=roads');
  }

  const values = [];
  const placeConditions = {
    habitations: [],
    roads: [],
    structures: [],
  };
  const workConditions = [];

  const directMap = {
    mandalId: {
      habitations: 'atlas_gp.mandal_id',
      roads: 'atlas_r.mandal_id',
      structures: 'atlas_a.mandal_id',
    },
    gpId: {
      habitations: 'atlas_h.gram_panchayat_id',
      roads: 'atlas_r.gp_id',
      structures: 'atlas_a.gp_id',
    },
  };

  for (const [name, columns] of Object.entries(directMap)) {
    if (filters[name] === undefined) continue;
    for (const layer of Object.keys(placeConditions)) {
      placeConditions[layer].push(nullableEquality(values, columns[layer], filters[name]));
    }
  }

  for (const [name, column] of WORK_FILTERS) {
    if (filters[name] === undefined) continue;
    workConditions.push(nullableEquality(values, `atlas_fw.${column}`, filters[name]));
  }

  if (filters.officerId !== undefined) {
    const officerPlaceholder = filters.officerId === 'not_recorded'
      ? null
      : appendValue(values, filters.officerId);
    if (officerPlaceholder === null) {
      workConditions.push(`NOT EXISTS (
        SELECT 1 FROM officer_assignments atlas_oa
        WHERE atlas_oa.work_id = atlas_fw.id
          AND atlas_oa.action = 'GRANT'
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
      )`);
    } else {
      workConditions.push(`EXISTS (
        SELECT 1 FROM officer_assignments atlas_oa
        WHERE atlas_oa.work_id = atlas_fw.id
          AND atlas_oa.user_id = ${officerPlaceholder}
          AND atlas_oa.action = 'GRANT'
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
      )`);
    }
  }

  const scopeParameterIndex = values.length + 1;
  const workScope = scopeFor(user, {
    workAlias: 'atlas_fw',
    parameterIndex: scopeParameterIndex,
  });
  values.push(...workScope.values);
  const statusScope = scopeFor(user, {
    workAlias: 'atlas_sw',
    parameterIndex: scopeParameterIndex,
  });

  const layers = filters.layer === undefined || filters.layer === 'all'
    ? ['habitations', 'roads', 'structures']
    : [filters.layer];
  const anyWorkFilter = workConditions.length > 0;

  for (const layer of layers) {
    if (!filters.includeTest) {
      const alias = layer === 'habitations' ? 'atlas_h' : layer === 'roads' ? 'atlas_r' : 'atlas_a';
      placeConditions[layer].push(`${alias}.is_test = false`);
    }

    if (filters.access !== undefined) {
      if (layer !== 'habitations') {
        placeConditions[layer].push('false');
      } else if (filters.access === 'not_recorded') {
        placeConditions[layer].push(`COALESCE(
          (SELECT atlas_ad.access
           FROM habitation_access_decisions atlas_ad
           WHERE atlas_ad.habitation_id = atlas_h.id
           ORDER BY atlas_ad.id DESC LIMIT 1),
          (SELECT atlas_ha.value
           FROM habitation_access atlas_ha
           WHERE atlas_ha.habitation_id = atlas_h.id
             AND atlas_ha.is_test = false
           ORDER BY atlas_ha.decided_at DESC, atlas_ha.id DESC LIMIT 1)
        ) IS NULL`);
      } else {
        const accessPlaceholder = appendValue(values, filters.access);
        placeConditions[layer].push(`COALESCE(
          (SELECT atlas_ad.access
           FROM habitation_access_decisions atlas_ad
           WHERE atlas_ad.habitation_id = atlas_h.id
           ORDER BY atlas_ad.id DESC LIMIT 1),
          (SELECT atlas_ha.value
           FROM habitation_access atlas_ha
           WHERE atlas_ha.habitation_id = atlas_h.id
             AND atlas_ha.is_test = false
           ORDER BY atlas_ha.decided_at DESC, atlas_ha.id DESC LIMIT 1)
        ) = ${accessPlaceholder}`);
      }
    }

    if (filters.no_linked_work !== undefined) {
      const alias = layer === 'habitations' ? 'atlas_h' : layer === 'roads' ? 'atlas_r' : 'atlas_a';
      const exists = `EXISTS (
        SELECT 1 FROM works atlas_fw
        WHERE ${workLinkSql(layer, alias, 'atlas_fw')}
          AND ${workScope.sql}
      )`;
      placeConditions[layer].push(filters.no_linked_work ? `NOT ${exists}` : exists);
    }

    if (filters.no_road_work !== undefined && layer === 'roads') {
      const exists = `EXISTS (
        SELECT 1 FROM works atlas_fw
        WHERE atlas_fw.road_id = atlas_r.id
          AND ${workScope.sql}
      )`;
      placeConditions[layer].push(filters.no_road_work ? `NOT ${exists}` : exists);
    }

    if (anyWorkFilter) {
      const alias = layer === 'habitations' ? 'atlas_h' : layer === 'roads' ? 'atlas_r' : 'atlas_a';
      placeConditions[layer].push(`EXISTS (
        SELECT 1 FROM works atlas_fw
        WHERE ${workLinkSql(layer, alias, 'atlas_fw')}
          AND ${workScope.sql}
          AND ${workConditions.join(' AND ')}
      )`);
    }
  }

  return {
    filters,
    values,
    layers,
    whereByLayer: Object.fromEntries(
      Object.entries(placeConditions).map(([layer, conditions]) => [
        layer,
        conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
      ]),
    ),
    workScopeSql: statusScope.sql,
    workFiltersSql: workConditions.length ? `AND ${workConditions.join(' AND ')}` : '',
    workScopeParameterIndex: scopeParameterIndex,
    includeTest: filters.includeTest === true,
    limit: filters.limit === undefined ? 50 : Math.min(Number(filters.limit), 200),
    offset: filters.offset === undefined ? 0 : Number(filters.offset),
  };
}

module.exports = { atlasQuerySchema, buildFilter };
