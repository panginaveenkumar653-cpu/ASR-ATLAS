const REVIEWER_ROLES = new Set(['AE_AEE', 'APPROVER', 'DEE', 'EE']);
const FIELD_ROLES = new Set(['EA', 'FIELD_OFFICER']);

function scopeFor(user, { workAlias = 'w', parameterIndex = 1 } = {}) {
  if (!user || typeof user.id !== 'string' || typeof user.role !== 'string') {
    throw new TypeError('scopeFor requires the authenticated user');
  }
  if (!/^[a-z][a-z0-9_]*$/i.test(workAlias)) {
    throw new TypeError('workAlias must be a SQL identifier');
  }
  if (!Number.isSafeInteger(parameterIndex) || parameterIndex < 1) {
    throw new TypeError('parameterIndex must be a positive integer');
  }

  const userParameter = `$${parameterIndex}`;
  if (user.role === 'DISTRICT_OFFICER') {
    return { sql: `${workAlias}.is_test = false`, values: [] };
  }

  if (FIELD_ROLES.has(user.role)) {
    return {
      sql: `${workAlias}.is_test = false AND EXISTS (
        SELECT 1
        FROM officer_assignments scoped_oa
        WHERE scoped_oa.work_id = ${workAlias}.id
          AND scoped_oa.user_id = ${userParameter}
          AND scoped_oa.role IN ('EA', 'FIELD_OFFICER')
          AND scoped_oa.action = 'GRANT'
          AND scoped_oa.valid_from <= CURRENT_TIMESTAMP
          AND (scoped_oa.valid_to IS NULL OR scoped_oa.valid_to > CURRENT_TIMESTAMP)
          AND NOT EXISTS (
            SELECT 1
            FROM officer_assignments newer_oa
            WHERE newer_oa.work_id = scoped_oa.work_id
              AND newer_oa.user_id = scoped_oa.user_id
              AND newer_oa.role = scoped_oa.role
              AND newer_oa.valid_from <= CURRENT_TIMESTAMP
              AND (newer_oa.valid_from, newer_oa.id) > (scoped_oa.valid_from, scoped_oa.id)
          )
      )`,
      values: [user.id],
    };
  }

  if (REVIEWER_ROLES.has(user.role)) {
    return {
      sql: `${workAlias}.is_test = false
        AND ${workAlias}.department_id IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM work_habitations scoped_wh
          JOIN habitations scoped_h ON scoped_h.id = scoped_wh.habitation_id
          LEFT JOIN gram_panchayats scoped_gp
            ON scoped_gp.id = scoped_h.gram_panchayat_id
          WHERE scoped_wh.work_id = ${workAlias}.id
            AND scoped_wh.is_test = false
            AND scoped_wh.action = 'LINK'
            AND EXISTS (
              SELECT 1
              FROM jurisdictions scoped_j
              WHERE scoped_j.user_id = ${userParameter}
                AND scoped_j.department_id = ${workAlias}.department_id
                AND scoped_j.is_test = false
                AND scoped_j.valid_from <= CURRENT_TIMESTAMP
                AND (scoped_j.valid_to IS NULL OR scoped_j.valid_to > CURRENT_TIMESTAMP)
                AND (
                  scoped_j.gp_id = scoped_h.gram_panchayat_id
                  OR (scoped_j.mandal_id = scoped_gp.mandal_id AND scoped_j.gp_id IS NULL)
                )
            )
        )
        AND NOT EXISTS (
          SELECT 1
          FROM work_habitations outside_wh
          JOIN habitations outside_h ON outside_h.id = outside_wh.habitation_id
          LEFT JOIN gram_panchayats outside_gp
            ON outside_gp.id = outside_h.gram_panchayat_id
          WHERE outside_wh.work_id = ${workAlias}.id
            AND outside_wh.is_test = false
            AND outside_wh.action = 'LINK'
            AND NOT EXISTS (
              SELECT 1
              FROM jurisdictions outside_j
              WHERE outside_j.user_id = ${userParameter}
                AND outside_j.department_id = ${workAlias}.department_id
                AND outside_j.is_test = false
                AND outside_j.valid_from <= CURRENT_TIMESTAMP
                AND (outside_j.valid_to IS NULL OR outside_j.valid_to > CURRENT_TIMESTAMP)
                AND (
                  outside_j.gp_id = outside_h.gram_panchayat_id
                  OR (outside_j.mandal_id = outside_gp.mandal_id AND outside_j.gp_id IS NULL)
                )
            )
        )`,
      values: [user.id],
    };
  }

  return { sql: 'false', values: [] };
}

module.exports = { scopeFor };
