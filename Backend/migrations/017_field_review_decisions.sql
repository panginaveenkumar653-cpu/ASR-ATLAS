ALTER TABLE works
    ADD COLUMN IF NOT EXISTS current_stage TEXT,
    ADD COLUMN IF NOT EXISTS current_progress_percent NUMERIC(5, 2)
        CHECK (
            current_progress_percent IS NULL
            OR current_progress_percent BETWEEN 0 AND 100
        ),
    ADD COLUMN IF NOT EXISTS current_status TEXT,
    ADD COLUMN IF NOT EXISTS current_last_update TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS current_report_id BIGINT REFERENCES field_reports(id);

CREATE INDEX IF NOT EXISTS field_photos_sha256_idx
    ON field_photos (sha256);

CREATE INDEX IF NOT EXISTS field_photos_capture_viewpoint_idx
    ON field_photos (work_id, viewpoint_id, captured_device_time DESC, id DESC);
