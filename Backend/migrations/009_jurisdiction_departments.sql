ALTER TABLE jurisdictions
    ADD COLUMN IF NOT EXISTS department_id BIGINT REFERENCES departments(id);

CREATE INDEX IF NOT EXISTS jurisdictions_user_department_active_idx
    ON jurisdictions (user_id, department_id, valid_from, valid_to)
    WHERE is_test = false;

WITH latest_assignments AS (
    SELECT ua.user_id,
           ua.mandal_id,
           ua.gp_id,
           ua.action,
           ua.created_at,
           u.is_test,
           row_number() OVER (
               PARTITION BY ua.user_id,
                   CASE
                       WHEN ua.mandal_id IS NOT NULL
                           THEN 'mandal:' || ua.mandal_id::text
                       ELSE 'gp:' || ua.gp_id::text
                   END
               ORDER BY ua.id DESC
           ) AS position
    FROM user_assignments ua
    JOIN users u ON u.id = ua.user_id
)
INSERT INTO jurisdictions
    (user_id, mandal_id, gp_id, valid_from, is_test)
SELECT user_id, mandal_id, gp_id, created_at, is_test
FROM latest_assignments la
WHERE la.position = 1
  AND la.action = 'GRANT'
  AND NOT EXISTS (
      SELECT 1
      FROM jurisdictions j
      WHERE j.user_id = la.user_id
        AND j.mandal_id IS NOT DISTINCT FROM la.mandal_id
        AND j.gp_id IS NOT DISTINCT FROM la.gp_id
        AND j.valid_from = la.created_at
  );
