ALTER TABLE habitations
    ADD COLUMN IF NOT EXISTS households INTEGER
        CHECK (households IS NULL OR households >= 0);

ALTER TABLE roads
    ADD COLUMN IF NOT EXISTS condition_status TEXT;

ALTER TABLE assets
    ADD COLUMN IF NOT EXISTS condition_status TEXT;

ALTER TABLE motorable_rules
    ADD COLUMN IF NOT EXISTS condition_status TEXT;

ALTER TABLE habitation_access_decisions
    ADD COLUMN IF NOT EXISTS client_decision_uuid UUID,
    ADD COLUMN IF NOT EXISTS request_hash CHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS habitation_access_decision_client_uuid_idx
    ON habitation_access_decisions (client_decision_uuid)
    WHERE client_decision_uuid IS NOT NULL;

CREATE INDEX IF NOT EXISTS motorable_rules_match_idx
    ON motorable_rules (road_type, condition_status, effective_from DESC, id DESC)
    WHERE is_test = false;

CREATE INDEX IF NOT EXISTS field_reports_habitation_timeline_idx
    ON field_reports (work_id, created_at DESC, id DESC)
    WHERE is_test = false;

CREATE INDEX IF NOT EXISTS field_photos_habitation_timeline_idx
    ON field_photos (work_id, created_at DESC, id DESC)
    WHERE is_test = false;

CREATE INDEX IF NOT EXISTS weekly_reports_habitation_timeline_idx
    ON weekly_reports (work_id, created_at DESC, id DESC)
    WHERE is_test = false;

CREATE INDEX IF NOT EXISTS photos_habitation_timeline_idx
    ON photos (work_id, created_at DESC, id DESC)
    WHERE is_test = false;
