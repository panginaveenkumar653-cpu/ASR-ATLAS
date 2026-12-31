CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS fixed_viewpoints (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_id BIGINT NOT NULL REFERENCES works(id),
    name TEXT,
    description TEXT,
    location geometry(Point, 4326),
    building_point geometry(Point, 4326),
    road_line geometry(LineString, 4326),
    compass_degrees NUMERIC(6, 2),
    active_from TIMESTAMPTZ NOT NULL DEFAULT now(),
    active_to TIMESTAMPTZ,
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS fixed_viewpoints_work_idx
    ON fixed_viewpoints (work_id, id);
CREATE INDEX IF NOT EXISTS fixed_viewpoints_location_idx
    ON fixed_viewpoints USING gist (location);
CREATE INDEX IF NOT EXISTS fixed_viewpoints_building_idx
    ON fixed_viewpoints USING gist (building_point);
CREATE INDEX IF NOT EXISTS fixed_viewpoints_road_idx
    ON fixed_viewpoints USING gist (road_line);

CREATE TABLE IF NOT EXISTS field_reports (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    report_uuid UUID NOT NULL UNIQUE,
    work_id BIGINT NOT NULL REFERENCES works(id),
    viewpoint_id BIGINT NOT NULL REFERENCES fixed_viewpoints(id),
    submitted_by BIGINT NOT NULL REFERENCES users(id),
    device_time TIMESTAMPTZ NOT NULL,
    server_time TIMESTAMPTZ NOT NULL DEFAULT now(),
    gps geometry(Point, 4326),
    gps_accuracy_meters NUMERIC(10, 2),
    compass_degrees NUMERIC(6, 2),
    stage TEXT,
    quantities JSONB,
    progress_percent NUMERIC(5, 2)
        CHECK (progress_percent IS NULL OR progress_percent BETWEEN 0 AND 100),
    expenditure NUMERIC(15, 2) CHECK (expenditure IS NULL OR expenditure >= 0),
    work_done TEXT,
    bottleneck TEXT,
    next_action TEXT,
    no_change_reason TEXT,
    gps_distance_meters NUMERIC(10, 2),
    gps_flag TEXT NOT NULL DEFAULT 'unknown'
        CHECK (gps_flag IN ('within_distance', 'poor_accuracy', 'out_of_range', 'unknown', 'no_fixed_point')),
    status TEXT NOT NULL DEFAULT 'submitted'
        CHECK (status IN ('submitted', 'under_review', 'returned', 'accepted')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS field_reports_work_idx
    ON field_reports (work_id, created_at DESC);
CREATE INDEX IF NOT EXISTS field_reports_viewpoint_idx
    ON field_reports (viewpoint_id, created_at DESC);
CREATE INDEX IF NOT EXISTS field_reports_submitter_idx
    ON field_reports (submitted_by, created_at DESC);
CREATE INDEX IF NOT EXISTS field_reports_gps_idx
    ON field_reports USING gist (gps);

CREATE TABLE IF NOT EXISTS field_photos (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    phone_photo_uuid UUID NOT NULL UNIQUE,
    report_uuid UUID NOT NULL,
    work_id BIGINT NOT NULL REFERENCES works(id),
    viewpoint_id BIGINT NOT NULL REFERENCES fixed_viewpoints(id),
    work_file_id BIGINT NOT NULL UNIQUE REFERENCES work_files(id),
    submitted_by BIGINT NOT NULL REFERENCES users(id),
    sha256 CHAR(64) NOT NULL UNIQUE,
    perceptual_hash TEXT,
    perceptual_hash_distance SMALLINT,
    captured_device_time TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'checking', 'requires_retake', 'review_duplicate', 'ready', 'rejected_duplicate')),
    checks JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS field_photos_report_uuid_idx
    ON field_photos (report_uuid);
CREATE INDEX IF NOT EXISTS field_photos_viewpoint_idx
    ON field_photos (work_id, viewpoint_id, created_at DESC);

CREATE TABLE IF NOT EXISTS field_photo_jobs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    photo_id BIGINT NOT NULL UNIQUE REFERENCES field_photos(id),
    state TEXT NOT NULL DEFAULT 'pending'
        CHECK (state IN ('pending', 'running', 'completed', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    locked_at TIMESTAMPTZ,
    lock_owner TEXT,
    last_error TEXT,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS field_photo_jobs_ready_idx
    ON field_photo_jobs (state, available_at, id);

CREATE TABLE IF NOT EXISTS field_ai_comparisons (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_id BIGINT NOT NULL REFERENCES works(id),
    viewpoint_id BIGINT NOT NULL REFERENCES fixed_viewpoints(id),
    current_photo_id BIGINT NOT NULL REFERENCES field_photos(id),
    baseline_photo_id BIGINT REFERENCES field_photos(id),
    previous_photo_id BIGINT REFERENCES field_photos(id),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'baseline_saved', 'missing_week', 'running', 'completed', 'ai_pending', 'cannot_compare')),
    provider TEXT,
    model TEXT,
    model_version TEXT,
    result JSONB,
    gap_days INTEGER,
    error_code TEXT,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS field_ai_comparisons_work_view_idx
    ON field_ai_comparisons (work_id, viewpoint_id, created_at DESC);
CREATE INDEX IF NOT EXISTS field_ai_comparisons_photo_idx
    ON field_ai_comparisons (current_photo_id);

CREATE TABLE IF NOT EXISTS field_ai_jobs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comparison_id BIGINT NOT NULL UNIQUE REFERENCES field_ai_comparisons(id),
    state TEXT NOT NULL DEFAULT 'pending'
        CHECK (state IN ('pending', 'running', 'completed', 'failed')),
    provider_attempt_order TEXT[] NOT NULL DEFAULT '{}',
    attempts INTEGER NOT NULL DEFAULT 0,
    available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    locked_at TIMESTAMPTZ,
    lock_owner TEXT,
    last_error TEXT,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS field_ai_jobs_ready_idx
    ON field_ai_jobs (state, available_at, id);

CREATE TABLE IF NOT EXISTS field_review_decisions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    report_uuid UUID NOT NULL,
    work_id BIGINT NOT NULL REFERENCES works(id),
    decision TEXT NOT NULL CHECK (decision IN ('accepted', 'returned')),
    reason TEXT,
    deadline TIMESTAMPTZ,
    decided_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (
        decision != 'returned'
        OR (reason IS NOT NULL AND deadline IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS field_review_decisions_report_idx
    ON field_review_decisions (report_uuid, created_at DESC);
CREATE INDEX IF NOT EXISTS field_review_decisions_work_idx
    ON field_review_decisions (work_id, created_at DESC);

CREATE TABLE IF NOT EXISTS field_ai_human_decisions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comparison_id BIGINT NOT NULL REFERENCES field_ai_comparisons(id),
    work_id BIGINT NOT NULL REFERENCES works(id),
    engineer_decision TEXT NOT NULL
        CHECK (engineer_decision IN (
            'confirmed',
            'disputed',
            'inspection_requested',
            'quantity_corrected'
        )),
    corrected_progress_percent NUMERIC(5, 2)
        CHECK (
            corrected_progress_percent IS NULL
            OR corrected_progress_percent BETWEEN 0 AND 100
        ),
    comment TEXT,
    decided_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS field_ai_human_decisions_comparison_idx
    ON field_ai_human_decisions (comparison_id, created_at DESC);

CREATE OR REPLACE FUNCTION reject_field_decision_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Field decisions are append-only'
        USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER immutable_field_review_decisions
BEFORE UPDATE OR DELETE ON field_review_decisions
FOR EACH ROW EXECUTE FUNCTION reject_field_decision_mutation();

CREATE TRIGGER immutable_field_ai_human_decisions
BEFORE UPDATE OR DELETE ON field_ai_human_decisions
FOR EACH ROW EXECUTE FUNCTION reject_field_decision_mutation();
