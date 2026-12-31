ALTER TABLE field_reports
    ALTER COLUMN viewpoint_id DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS content_hash CHAR(64),
    ADD COLUMN IF NOT EXISTS week_start DATE,
    ADD COLUMN IF NOT EXISTS week_end DATE,
    ADD COLUMN IF NOT EXISTS device_time_zone TEXT,
    ADD COLUMN IF NOT EXISTS review_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS photo_uuids JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS next_visit_date DATE;

ALTER TABLE field_reports
    DROP CONSTRAINT IF EXISTS field_reports_gps_flag_check;
ALTER TABLE field_reports
    ADD CONSTRAINT field_reports_gps_flag_check
    CHECK (gps_flag IN (
        'within_distance', 'poor_accuracy', 'out_of_range', 'unknown',
        'no_fixed_point', 'ok', 'mismatch', 'uncertain', 'not_available'
    ));

ALTER TABLE field_photos
    ADD COLUMN IF NOT EXISTS device_time_zone TEXT,
    ADD COLUMN IF NOT EXISTS server_received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS gps_fix_time TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS gps_accuracy_meters NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS mock_flag BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS heading_degrees NUMERIC(6, 2),
    ADD COLUMN IF NOT EXISTS app_version TEXT,
    ADD COLUMN IF NOT EXISTS gps geometry(Point, 4326),
    ADD COLUMN IF NOT EXISTS gps_distance_meters NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS gps_flag TEXT NOT NULL DEFAULT 'not_available',
    ADD COLUMN IF NOT EXISTS review_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS content_hash CHAR(64);

ALTER TABLE field_photos
    DROP CONSTRAINT IF EXISTS field_photos_sha256_key;
ALTER TABLE field_photos
    DROP CONSTRAINT IF EXISTS field_photos_gps_flag_check;
ALTER TABLE field_photos
    ADD CONSTRAINT field_photos_gps_flag_check
    CHECK (gps_flag IN ('ok', 'mismatch', 'uncertain', 'not_available'));

CREATE INDEX IF NOT EXISTS field_reports_device_time_idx
    ON field_reports (device_time);
CREATE INDEX IF NOT EXISTS field_photos_gps_idx
    ON field_photos USING gist (gps);
