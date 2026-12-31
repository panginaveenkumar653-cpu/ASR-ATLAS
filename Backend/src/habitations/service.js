const { z } = require('zod');
const pool = require('../db/pool');
const { HttpError } = require('../errors');
const { scopeFor } = require('../auth/scope-for');

const FACILITY_TYPES = [
  'school',
  'college',
  'anganwadi',
  'phc',
  'hospital',
  'water_point',
  'police_station',
  'government_office',
];

const facilityTypeMapSchema = z.object({
  school: z.array(z.string().trim().min(1).max(200)).optional(),
  college: z.array(z.string().trim().min(1).max(200)).optional(),
  anganwadi: z.array(z.string().trim().min(1).max(200)).optional(),
  phc: z.array(z.string().trim().min(1).max(200)).optional(),
  hospital: z.array(z.string().trim().min(1).max(200)).optional(),
  water_point: z.array(z.string().trim().min(1).max(200)).optional(),
  police_station: z.array(z.string().trim().min(1).max(200)).optional(),
  government_office: z.array(z.string().trim().min(1).max(200)).optional(),
}).strict();

const facilityFarLimitSchema = z.number().finite().nonnegative();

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

function accessCalculationCte(habitationPredicate) {
  return `WITH access_calculation AS (
    SELECT h.id,
           h.app_id,
           h.source_id,
           COALESCE(h.location, h.geom) AS location,
           nearest.road_uuid AS "roadId",
           nearest.road_name AS "roadName",
           nearest.road_type AS "roadType",
           nearest.distance_m AS "distanceMeters",
           CASE
             WHEN COALESCE(h.location, h.geom) IS NULL
               OR nearest.distance_m IS NULL THEN 'Unknown'
             WHEN nearest.distance_m > 500 THEN 'Suspected unconnected'
             ELSE 'Connected'
           END AS calculated_access,
           CASE
             WHEN EXISTS (
               SELECT 1
               FROM motorable_rules agreed_rule
               WHERE agreed_rule.is_test = false
                 AND agreed_rule.agreed_by IS NOT NULL
                 AND agreed_rule.agreed_on IS NOT NULL
                 AND (agreed_rule.effective_from IS NULL
                      OR agreed_rule.effective_from <= CURRENT_DATE)
                 AND (agreed_rule.effective_to IS NULL
                      OR agreed_rule.effective_to >= CURRENT_DATE)
             ) THEN 'Agreed'
             ELSE 'Draft rule'
           END AS "ruleStatus"
    FROM habitations h
    LEFT JOIN LATERAL (
      SELECT r.uuid_id::text AS road_uuid,
             r.name AS road_name,
             r.road_type,
             ST_Distance(
               COALESCE(h.location, h.geom)::geography,
               r.geom::geography
             ) AS distance_m
      FROM roads r
      JOIN LATERAL (
        SELECT mr.motorable, mr.agreed_by, mr.agreed_on
        FROM motorable_rules mr
        WHERE mr.road_type = r.road_type
          AND mr.condition_status = r.condition_status
          AND mr.condition_status IS NOT NULL
          AND mr.is_test = false
          AND (mr.effective_from IS NULL OR mr.effective_from <= CURRENT_DATE)
          AND (mr.effective_to IS NULL OR mr.effective_to >= CURRENT_DATE)
        ORDER BY mr.effective_from DESC NULLS LAST, mr.id DESC
        LIMIT 1
      ) current_rule
        ON current_rule.motorable = true
       AND current_rule.agreed_by IS NOT NULL
       AND current_rule.agreed_on IS NOT NULL
      WHERE r.is_test = false
        AND r.geom IS NOT NULL
        AND COALESCE(h.location, h.geom) IS NOT NULL
      ORDER BY ST_Distance(
                 COALESCE(h.location, h.geom)::geography,
                 r.geom::geography
               ),
               r.id
      LIMIT 1
    ) nearest ON true
    WHERE h.is_test = false
      AND ${habitationPredicate}
  )`;
}

async function getHabitation(habitationId, user) {
  return withReadSnapshot(async (client) => {
    const scope = scopeFor(user, {
      workAlias: 'doli_work',
      parameterIndex: 2,
    });
    const result = await client.query(
      `${accessCalculationCte('h.id = $1')}
       SELECT h.id::text AS id,
              h.uuid_id::text AS "uuidId",
              h.name,
              h.gram_panchayat_id::text AS "gpId",
              gp.name AS gp,
              gp.mandal_id::text AS "mandalId",
              m.name AS mandal,
              h.households,
              CASE
                WHEN ac.location IS NULL THEN NULL
                ELSE ST_AsGeoJSON(ac.location, 6, 0)::jsonb
              END AS location,
              CASE
                WHEN decision.access IS NOT NULL THEN decision.access
                WHEN field_check.value IS NOT NULL THEN field_check.value
                ELSE ac.calculated_access
              END AS "accessValue",
              CASE
                WHEN decision.access IS NOT NULL THEN 'officer_decision'
                WHEN field_check.value IS NOT NULL THEN 'field_check'
                ELSE 'map_check'
              END AS "accessBasis",
              CASE
                WHEN decision.access IS NOT NULL THEN decision.created_at
                WHEN field_check.value IS NOT NULL THEN field_check.decided_at
                ELSE source_access.decided_at
              END AS "accessDate",
              CASE
                WHEN decision.access IS NOT NULL THEN decision.distance_m
                WHEN field_check.value IS NOT NULL THEN field_check.distance_m
                ELSE ac."distanceMeters"
              END AS "accessDistanceMeters",
              source_access.value AS "sourceAccess",
              ac."ruleStatus",
              CASE WHEN ac."roadId" IS NULL THEN NULL
                   ELSE jsonb_build_object(
                     'id', ac."roadId",
                     'name', ac."roadName",
                     'type', ac."roadType",
                     'distanceMeters', ac."distanceMeters"
                   )
              END AS "nearestMotorableRoad",
              doli.doli_status AS "doliStatus",
              doli.doli_status_source AS "doliStatusSource",
              doli.doli_status_source_date AS "doliStatusSourceDate"
       FROM habitations h
       JOIN access_calculation ac ON ac.id = h.id
       LEFT JOIN gram_panchayats gp ON gp.id = h.gram_panchayat_id
       LEFT JOIN mandals m ON m.id = gp.mandal_id
       LEFT JOIN LATERAL (
         SELECT ad.access,
                ad.distance_m::double precision AS distance_m,
                ad.created_at
         FROM habitation_access_decisions ad
         WHERE ad.habitation_id = h.id
         ORDER BY ad.id DESC
         LIMIT 1
       ) decision ON true
       LEFT JOIN LATERAL (
         SELECT ha.value,
                ha.distance_m::double precision AS distance_m,
                ha.decided_at
         FROM habitation_access ha
         WHERE ha.habitation_id = h.id
           AND ha.basis = 'field_check'
           AND ha.is_test = false
         ORDER BY ha.decided_at DESC, ha.id DESC
         LIMIT 1
       ) field_check ON true
       LEFT JOIN LATERAL (
         SELECT ha.value, ha.decided_at
         FROM habitation_access ha
         WHERE ha.habitation_id = h.id
           AND ha.basis = 'map_check'
           AND ha.is_test = false
         ORDER BY ha.decided_at DESC, ha.id DESC
         LIMIT 1
       ) source_access ON true
       LEFT JOIN LATERAL (
         SELECT doli_work.doli_status,
                doli_work.doli_status_source,
                doli_work.doli_status_source_date
         FROM works doli_work
         JOIN work_habitations doli_link
           ON doli_link.work_id = doli_work.id
          AND doli_link.habitation_id = h.id
          AND doli_link.action = 'LINK'
          AND doli_link.is_test = false
         WHERE doli_work.doli_status IS NOT NULL
           AND ${scope.sql}
         ORDER BY doli_work.doli_status_source_date DESC NULLS LAST,
                  doli_work.id DESC
         LIMIT 1
       ) doli ON true
       WHERE h.id = $1 AND h.is_test = false`,
      [habitationId, ...scope.values],
    );
    if (!result.rowCount) {
      throw new HttpError(404, 'Habitation not found');
    }

    const row = result.rows[0];
    return {
      id: row.id,
      uuidId: row.uuidId,
      name: row.name,
      gp: row.gp === null ? null : { id: row.gpId, name: row.gp },
      mandal: row.mandal === null ? null : { id: row.mandalId, name: row.mandal },
      location: row.location,
      households: row.households,
      access: {
        value: row.accessValue,
        basis: row.accessBasis,
        date: row.accessDate,
        distanceMeters: row.accessDistanceMeters,
        sourceValue: row.sourceAccess,
        ruleStatus: row.ruleStatus,
      },
      nearestMotorableRoad: row.nearestMotorableRoad,
      doliStatus: row.doliStatus === null ? null : {
        value: row.doliStatus,
        source: row.doliStatusSource,
        date: row.doliStatusSourceDate,
      },
    };
  });
}

async function loadFacilitySettings(client) {
  const result = await client.query(
    `SELECT key, value_json
     FROM app_config
     WHERE key = ANY($1::text[])`,
    [['facility_type_map', 'facility_far_limit_m']],
  );
  const settings = new Map(result.rows.map((row) => [row.key, row.value_json]));
  let typeMap = {};
  let farLimitMeters = null;
  if (settings.has('facility_type_map')) {
    const parsed = facilityTypeMapSchema.safeParse(settings.get('facility_type_map'));
    if (!parsed.success) {
      throw new HttpError(500, 'Facility type map configuration is invalid');
    }
    typeMap = Object.fromEntries(
      Object.entries(parsed.data).map(([category, values]) => [
        category,
        [...new Set(values.map((value) => value.trim()))],
      ]),
    );
  }
  if (settings.has('facility_far_limit_m')) {
    const parsed = facilityFarLimitSchema.safeParse(settings.get('facility_far_limit_m'));
    if (!parsed.success) {
      throw new HttpError(500, 'Facility distance configuration is invalid');
    }
    farLimitMeters = parsed.data;
  }
  return { typeMap, farLimitMeters };
}

function countStatuses(works) {
  const counts = new Map();
  for (const work of works) {
    const key = work.status === null ? '\u0000' : work.status;
    const current = counts.get(key);
    if (current) {
      current.count += 1;
    } else {
      counts.set(key, { status: work.status, count: 1 });
    }
  }
  return [...counts.values()].sort((left, right) => {
    if (left.status === null) return 1;
    if (right.status === null) return -1;
    return left.status.localeCompare(right.status);
  });
}

async function getHabitationNearby(habitationId, km, user) {
  const radiusMeters = km * 1000;
  return withReadSnapshot(async (client) => {
    const targetResult = await client.query(
      `SELECT h.id::text AS id,
              h.name,
              h.gram_panchayat_id::text AS "gpId"
       FROM habitations h
       WHERE h.id = $1 AND h.is_test = false`,
      [habitationId],
    );
    if (!targetResult.rowCount) {
      throw new HttpError(404, 'Habitation not found');
    }

    const scope = scopeFor(user, {
      workAlias: 'near_work',
      parameterIndex: 3,
    });
    const workResult = await client.query(
      `WITH target AS (
         SELECT COALESCE(location, geom) AS location
         FROM habitations
         WHERE id = $1 AND is_test = false
       ),
       work_rows AS (
         SELECT near_work.id,
                near_work.uuid_id::text AS "uuidId",
                near_work.work_number AS "workNumber",
                near_work.name,
                link_state.is_linked AS linked,
                CASE WHEN link_state.is_linked THEN 'linked' ELSE 'nearby' END AS link,
                CASE
                  WHEN target.location IS NULL OR
                       COALESCE(near_road.geom::geography, near_asset.geom::geography) IS NULL
                    THEN NULL
                  ELSE ST_Distance(
                    target.location::geography,
                    COALESCE(near_road.geom::geography, near_asset.geom::geography)
                  )
                END AS "distanceMeters",
                near_work.app_status AS status,
                near_work.source_status AS "sourceStatus",
                latest_report.progress_percent::text AS progress,
                near_work.sanctioned_amount::text AS cost,
                near_department.name AS department,
                latest_report.report_uuid::text AS "lastAcceptedReportId",
                latest_report.created_at AS "lastAcceptedAt",
                officers.items AS "currentOfficers",
                near_contractor.name AS contractor
         FROM target
         JOIN works near_work
           ON near_work.is_test = false
          AND ${scope.sql}
         LEFT JOIN roads near_road ON near_road.id = near_work.road_id
         LEFT JOIN assets near_asset ON near_asset.id = near_work.asset_id
         LEFT JOIN departments near_department
           ON near_department.id = near_work.department_id
         LEFT JOIN contractors near_contractor
           ON near_contractor.id = near_work.contractor_id
         LEFT JOIN LATERAL (
           SELECT EXISTS (
             SELECT 1
             FROM work_habitations near_link
             WHERE near_link.work_id = near_work.id
               AND near_link.habitation_id = $1
               AND near_link.action = 'LINK'
               AND near_link.is_test = false
               AND NOT EXISTS (
                 SELECT 1
                 FROM work_habitations newer_link
                 WHERE newer_link.work_id = near_link.work_id
                   AND newer_link.habitation_id = near_link.habitation_id
                   AND newer_link.id > near_link.id
                   AND newer_link.is_test = false
               )
           ) AS is_linked
         ) link_state ON true
         LEFT JOIN LATERAL (
           SELECT report_uuid, progress_percent, created_at
           FROM field_reports
           WHERE work_id = near_work.id
             AND status = 'accepted'
             AND is_test = false
           ORDER BY created_at DESC, id DESC
           LIMIT 1
         ) latest_report ON true
         LEFT JOIN LATERAL (
           SELECT COALESCE(
             jsonb_agg(
               jsonb_build_object(
                 'id', assigned.id,
                 'name', assigned.full_name,
                 'role', assigned.role
               )
               ORDER BY assigned.full_name, assigned.id
             ),
             '[]'::jsonb
           ) AS items
           FROM (
             SELECT DISTINCT ON (oa.user_id, oa.role)
                    user_row.id::text AS id,
                    user_row.full_name,
                    oa.role
             FROM officer_assignments oa
             JOIN users user_row
               ON user_row.id = oa.user_id
              AND user_row.is_active = true
             WHERE oa.work_id = near_work.id
               AND oa.action = 'GRANT'
               AND oa.valid_from <= CURRENT_TIMESTAMP
               AND (oa.valid_to IS NULL OR oa.valid_to > CURRENT_TIMESTAMP)
               AND NOT EXISTS (
                 SELECT 1
                 FROM officer_assignments newer_oa
                 WHERE newer_oa.work_id = oa.work_id
                   AND newer_oa.user_id = oa.user_id
                   AND newer_oa.role = oa.role
                   AND newer_oa.valid_from <= CURRENT_TIMESTAMP
                   AND (newer_oa.valid_from, newer_oa.id) > (oa.valid_from, oa.id)
               )
             ORDER BY oa.user_id, oa.role, oa.valid_from DESC, oa.id DESC
           ) assigned
         ) officers ON true
         WHERE link_state.is_linked
            OR (
              target.location IS NOT NULL
              AND COALESCE(near_road.geom::geography, near_asset.geom::geography) IS NOT NULL
              AND ST_DWithin(
                target.location::geography,
                COALESCE(near_road.geom::geography, near_asset.geom::geography),
                $2
              )
            )
       )
       SELECT *
       FROM work_rows
       ORDER BY linked DESC, "distanceMeters" NULLS LAST, id`,
      [habitationId, radiusMeters, ...scope.values],
    );
    const works = workResult.rows.map((row) => ({
      id: row.id,
      uuidId: row.uuidId,
      workNumber: row.workNumber,
      name: row.name,
      link: row.link,
      distanceMeters: row.distanceMeters,
      status: row.status,
      sourceStatus: row.sourceStatus,
      progress: row.progress,
      cost: row.cost,
      department: row.department,
      lastAcceptedUpdate: row.lastAcceptedAt === null ? null : {
        reportId: row.lastAcceptedReportId,
        at: row.lastAcceptedAt,
        progress: row.progress,
      },
      contractor: row.contractor,
      currentOfficers: row.currentOfficers,
    }));

    const activeWorkScope = scopeFor(user, {
      workAlias: 'building_work',
      parameterIndex: 3,
    });
    const buildingResult = await client.query(
      `WITH target AS (
         SELECT COALESCE(location, geom) AS location
         FROM habitations
         WHERE id = $1 AND is_test = false
       )
       SELECT building.uuid_id::text AS id,
              building.name,
              building.asset_type AS type,
              building.condition_status AS condition,
              ST_Distance(
                target.location::geography,
                building.geom::geography
              ) AS "distanceMeters"
       FROM target
       JOIN assets building
         ON building.geom IS NOT NULL
        AND building.is_test = false
        AND target.location IS NOT NULL
        AND ST_DWithin(
          target.location::geography,
          building.geom::geography,
          $2
        )
       WHERE (
         building.condition_status IS NULL
         OR lower(btrim(building.condition_status)) <> 'under construction'
       )
         AND NOT EXISTS (
           SELECT 1
           FROM works building_work
           WHERE building_work.asset_id = building.id
             AND ${activeWorkScope.sql}
             AND (
               building_work.app_status IS NULL
               OR building_work.app_status NOT IN (
                 'Completed, handover pending',
                 'Handed over'
               )
             )
         )
       ORDER BY "distanceMeters", building.id`,
      [habitationId, radiusMeters, ...activeWorkScope.values],
    );

    const { typeMap, farLimitMeters } = await loadFacilitySettings(client);
    const facilityScope = scopeFor(user, {
      workAlias: 'facility_work',
      parameterIndex: 3,
    });
    const facilityResult = await client.query(
      `WITH target AS (
         SELECT COALESCE(location, geom) AS location
         FROM habitations
         WHERE id = $2 AND is_test = false
       ),
       category_types AS (
         SELECT type_map.key AS category,
                jsonb_array_elements_text(type_map.value) AS asset_type
         FROM jsonb_each($1::jsonb) type_map
       ),
       ranked_facilities AS (
         SELECT category_types.category,
                facility.id,
                facility.name,
                facility.condition_status AS condition,
                facility.geom,
                ST_Distance(
                  target.location::geography,
                  facility.geom::geography
                ) AS distance_m,
                row_number() OVER (
                  PARTITION BY category_types.category
                  ORDER BY ST_Distance(
                    target.location::geography,
                    facility.geom::geography
                  ),
                  facility.id
                ) AS position
         FROM category_types
         CROSS JOIN target
         JOIN assets facility
           ON lower(facility.asset_type) = lower(category_types.asset_type)
          AND facility.geom IS NOT NULL
          AND facility.is_test = false
         WHERE target.location IS NOT NULL
           AND (
             facility.condition_status IS NULL
             OR lower(btrim(facility.condition_status)) <> 'under construction'
           )
           AND NOT EXISTS (
             SELECT 1
             FROM works facility_work
             WHERE facility_work.asset_id = facility.id
               AND ${facilityScope.sql}
               AND (
                 facility_work.app_status IS NULL
                 OR facility_work.app_status NOT IN (
                   'Completed, handover pending',
                   'Handed over'
                 )
               )
           )
       )
       SELECT ranked.category,
              ranked.id::text AS id,
              ranked.name,
              ranked.condition,
              ranked.distance_m AS metres,
              village.name AS village
       FROM ranked_facilities ranked
       LEFT JOIN LATERAL (
         SELECT nearest_village.name
         FROM habitations nearest_village
         WHERE nearest_village.is_test = false
           AND COALESCE(nearest_village.location, nearest_village.geom) IS NOT NULL
         ORDER BY ST_Distance(
           COALESCE(nearest_village.location, nearest_village.geom)::geography,
           ranked.geom::geography
         ),
         nearest_village.id
         LIMIT 1
       ) village ON true
       WHERE ranked.position = 1`,
      [JSON.stringify(typeMap), habitationId, ...facilityScope.values],
    );

    const villagesResult = await client.query(
      `WITH target AS (
         SELECT COALESCE(location, geom) AS location
         FROM habitations
         WHERE id = $1 AND is_test = false
       )
       SELECT nearby.uuid_id::text AS id,
              nearby.name,
              nearby.gram_panchayat_id::text AS "gpId",
              gp.name AS gp,
              ST_Distance(
                target.location::geography,
                COALESCE(nearby.location, nearby.geom)::geography
              ) AS distance
       FROM target
       JOIN habitations nearby
         ON nearby.id <> $1
        AND nearby.is_test = false
        AND COALESCE(nearby.location, nearby.geom) IS NOT NULL
        AND target.location IS NOT NULL
        AND ST_DWithin(
          target.location::geography,
          COALESCE(nearby.location, nearby.geom)::geography,
          $2
        )
       LEFT JOIN gram_panchayats gp
         ON gp.id = nearby.gram_panchayat_id
       ORDER BY distance, nearby.id`,
      [habitationId, radiusMeters],
    );

    const facilities = Object.fromEntries(FACILITY_TYPES.map((category) => [category, null]));
    for (const row of facilityResult.rows) {
      facilities[row.category] = {
        id: row.id,
        name: row.name,
        village: row.village,
        condition: row.condition,
        metres: row.metres,
        farFlag: farLimitMeters === null ? null : row.metres > farLimitMeters,
      };
    }

    return {
      habitation: targetResult.rows[0],
      km,
      works,
      statusCounts: countStatuses(works),
      existingBuildingsNoActiveWork: buildingResult.rows,
      facilities,
      villages: villagesResult.rows.map((row) => ({
        ...row,
        distanceType: 'straight_line',
      })),
      roadDistance: null,
    };
  });
}

const timelinePaginationSchema = z.object({
  limit: z.string().regex(/^[1-9]\d{0,2}$/).optional(),
  offset: z.string().regex(/^\d{1,9}$/).optional(),
}).strict();

async function getHabitationTimeline(habitationId, query, user) {
  const parsed = timelinePaginationSchema.safeParse(query);
  if (!parsed.success) {
    throw new HttpError(400, 'Invalid timeline pagination');
  }
  const limit = parsed.data.limit === undefined
    ? 50
    : Math.min(Number(parsed.data.limit), 100);
  const offset = parsed.data.offset === undefined ? 0 : Number(parsed.data.offset);
  const scope = scopeFor(user, {
    workAlias: 'timeline_work',
    parameterIndex: 2,
  });
  return withReadSnapshot(async (client) => {
    const habitation = await client.query(
      'SELECT id FROM habitations WHERE id = $1 AND is_test = false',
      [habitationId],
    );
    if (!habitation.rowCount) {
      throw new HttpError(404, 'Habitation not found');
    }

    const result = await client.query(
      `WITH scoped_work AS (
         SELECT timeline_work.id
         FROM works timeline_work
         WHERE ${scope.sql}
           AND timeline_work.is_test = false
           AND EXISTS (
             SELECT 1
             FROM work_habitations timeline_link
             WHERE timeline_link.work_id = timeline_work.id
               AND timeline_link.habitation_id = $1
               AND timeline_link.action = 'LINK'
               AND timeline_link.is_test = false
               AND NOT EXISTS (
                 SELECT 1
                 FROM work_habitations newer_link
                 WHERE newer_link.work_id = timeline_link.work_id
                   AND newer_link.habitation_id = timeline_link.habitation_id
                   AND newer_link.id > timeline_link.id
                   AND newer_link.is_test = false
               )
           )
       ),
       timeline AS (
         SELECT 'visit'::text AS kind,
                fr.report_uuid::text AS id,
                fr.work_id::text AS "workId",
                CASE fr.status
                  WHEN 'accepted' THEN 'Accepted'
                  WHEN 'returned' THEN 'Returned'
                  ELSE 'Reported, awaiting review'
                END AS state,
                fr.status AS "sourceState",
                fr.progress_percent::text AS progress,
                fr.stage,
                fr.device_time AS "deviceTime",
                fr.created_at AS "createdAt",
                fr.gps AS location,
                fr.id AS sort_id
         FROM scoped_work sw
         JOIN field_reports fr
           ON fr.work_id = sw.id AND fr.is_test = false
         UNION ALL
         SELECT 'report'::text,
                wr.uuid_id::text,
                wr.work_id::text,
                CASE latest_decision.decision
                  WHEN 'APPROVED' THEN 'Accepted'
                  WHEN 'REJECTED' THEN 'Returned'
                  ELSE 'Reported, awaiting review'
                END,
                latest_decision.decision,
                NULL::text,
                NULL::text,
                NULL::timestamptz,
                wr.created_at,
                NULL::geometry,
                wr.id
         FROM scoped_work sw
         JOIN weekly_reports wr
           ON wr.work_id = sw.id AND wr.is_test = false
         LEFT JOIN LATERAL (
           SELECT decision
           FROM review_decisions
           WHERE submission_type = 'WEEKLY_REPORT'
             AND submission_id = wr.id
           ORDER BY id DESC
           LIMIT 1
         ) latest_decision ON true
         UNION ALL
         SELECT 'photo'::text,
                fp.uuid_id::text,
                fp.work_id::text,
                fp.status,
                fp.status,
                NULL::text,
                NULL::text,
                fp.captured_device_time,
                fp.created_at,
                NULL::geometry,
                fp.id
         FROM scoped_work sw
         JOIN field_photos fp
           ON fp.work_id = sw.id AND fp.is_test = false
         UNION ALL
         SELECT 'photo'::text,
                legacy_photo.uuid_id::text,
                legacy_photo.work_id::text,
                NULL::text,
                NULL::text,
                NULL::text,
                NULL::text,
                legacy_photo.captured_at,
                COALESCE(legacy_photo.captured_at, legacy_photo.created_at),
                NULL::geometry,
                legacy_photo.id
         FROM scoped_work sw
         JOIN photos legacy_photo
           ON legacy_photo.work_id = sw.id AND legacy_photo.is_test = false
       ),
       page AS (
         SELECT kind, id, "workId", state, "sourceState", progress, stage,
                "deviceTime", "createdAt",
                CASE WHEN location IS NULL THEN NULL
                     ELSE ST_AsGeoJSON(location, 6, 0)::jsonb
                END AS location,
                sort_id
         FROM timeline
         ORDER BY "createdAt" DESC NULLS LAST, sort_id DESC, kind
         LIMIT $${scope.values.length + 2}
         OFFSET $${scope.values.length + 3}
       )
       SELECT (SELECT count(*)::text FROM timeline) AS total,
              COALESCE(
                jsonb_agg(
                  jsonb_build_object(
                    'kind', kind,
                    'id', id,
                    'workId', "workId",
                    'state', state,
                    'sourceState', "sourceState",
                    'progress', progress,
                    'stage', stage,
                    'deviceTime', "deviceTime",
                    'createdAt', "createdAt",
                    'location', location
                  )
                  ORDER BY "createdAt" DESC NULLS LAST, sort_id DESC, kind
                ),
                '[]'::jsonb
              ) AS items
       FROM page`,
      [habitationId, ...scope.values, limit, offset],
    );
    const total = Number(result.rows[0].total);
    const items = result.rows[0].items;
    return {
      items,
      total,
      nextCursor: offset + items.length < total
        ? String(offset + items.length)
        : null,
    };
  });
}

async function getAccessDifferences() {
  const result = await pool.query(
    `${accessCalculationCte('true')}
     SELECT access_calculation.id::text AS id,
            access_calculation.app_id AS "appId",
            access_calculation.source_id AS "sourceId",
            source_access.value AS "sourceAccess",
            access_calculation.calculated_access AS "calculatedAccess",
            access_calculation."distanceMeters"
     FROM access_calculation
     JOIN LATERAL (
       SELECT ha.value
       FROM habitation_access ha
       WHERE ha.habitation_id = access_calculation.id
         AND ha.basis = 'map_check'
         AND ha.is_test = false
       ORDER BY ha.decided_at DESC, ha.id DESC
       LIMIT 1
     ) source_access ON true
     WHERE source_access.value IS DISTINCT FROM access_calculation.calculated_access
     ORDER BY access_calculation.id`,
  );
  return result.rows;
}

module.exports = {
  FACILITY_TYPES,
  getAccessDifferences,
  getHabitation,
  getHabitationNearby,
  getHabitationTimeline,
};
