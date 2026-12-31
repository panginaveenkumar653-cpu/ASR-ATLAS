ALTER TABLE field_reports
    ADD COLUMN IF NOT EXISTS supersedes_report_uuid UUID;

CREATE INDEX IF NOT EXISTS field_reports_supersedes_idx
    ON field_reports (supersedes_report_uuid, created_at DESC);

CREATE TABLE IF NOT EXISTS dashboard_queue_exports (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    queue_name TEXT NOT NULL CHECK (queue_name IN (
        'missing_reports',
        'delayed',
        'stalled',
        'unpaid_certified_bills',
        'returned_reports',
        'awaiting_handover'
    )),
    filter_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    record_count INTEGER NOT NULL CHECK (record_count >= 0),
    file_object_key TEXT,
    requested_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS dashboard_queue_exports_requester_idx
    ON dashboard_queue_exports (requested_by, created_at DESC);
