CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE OR REPLACE FUNCTION reject_append_only_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Append-only rows cannot be updated or deleted'
        USING ERRCODE = '55000';
END;
$$;

DO $$
DECLARE
    table_name TEXT;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'mandals',
        'gram_panchayats',
        'habitations',
        'habitation_access',
        'habitation_proposals',
        'departments',
        'assets',
        'roads',
        'works',
        'work_habitations',
        'damage_records',
        'users',
        'roles',
        'jurisdictions',
        'officer_assignments',
        'contractors',
        'sessions',
        'grants',
        'agreements',
        'extensions',
        'bills',
        'payments',
        'handovers',
        'fixed_viewpoints',
        'viewpoints',
        'weekly_reports',
        'photos',
        'photo_checks',
        'ai_comparisons',
        'ai_decisions',
        'review_decisions',
        'field_review_decisions',
        'issues',
        'actions',
        'import_batches',
        'import_errors',
        'corrections',
        'status_map',
        'motorable_rules',
        'app_config',
        'audit_log'
    ]
    LOOP
        IF to_regclass('public.' || table_name) IS NULL THEN
            CONTINUE;
        END IF;
        EXECUTE format(
            'ALTER TABLE %I ADD COLUMN IF NOT EXISTS uuid_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE',
            table_name
        );
        EXECUTE format(
            'ALTER TABLE %I ADD COLUMN IF NOT EXISTS app_id TEXT',
            table_name
        );
        EXECUTE format(
            'ALTER TABLE %I ADD COLUMN IF NOT EXISTS source_id TEXT',
            table_name
        );
        EXECUTE format(
            'ALTER TABLE %I ADD COLUMN IF NOT EXISTS source_pack TEXT',
            table_name
        );
    END LOOP;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS mandals_pack_app_id_idx
    ON mandals (source_pack, app_id) WHERE app_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS gram_panchayats_pack_app_id_idx
    ON gram_panchayats (source_pack, app_id) WHERE app_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS habitations_pack_app_id_idx
    ON habitations (source_pack, app_id) WHERE app_id IS NOT NULL;

ALTER TABLE mandals ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE gram_panchayats ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE habitations ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE habitations ADD COLUMN IF NOT EXISTS geom geometry(Point, 4326);
ALTER TABLE habitations ADD COLUMN IF NOT EXISTS location geometry(Point, 4326);

UPDATE habitations
SET location = geom
WHERE location IS NULL AND geom IS NOT NULL;

CREATE INDEX IF NOT EXISTS mandals_uuid_idx ON mandals (uuid_id);
CREATE INDEX IF NOT EXISTS gram_panchayats_uuid_idx ON gram_panchayats (uuid_id);
CREATE INDEX IF NOT EXISTS habitations_uuid_idx ON habitations (uuid_id);
CREATE INDEX IF NOT EXISTS habitations_geom_gist ON habitations USING gist (geom);
CREATE INDEX IF NOT EXISTS habitations_geom_geography
    ON habitations USING gist ((geom::geography));
CREATE INDEX IF NOT EXISTS habitations_location_gist
    ON habitations USING gist (location);
CREATE INDEX IF NOT EXISTS habitations_location_geography
    ON habitations USING gist ((location::geography));

CREATE TABLE IF NOT EXISTS habitation_access (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    app_id TEXT,
    source_id TEXT,
    source_pack TEXT,
    habitation_id BIGINT NOT NULL REFERENCES habitations(id),
    value TEXT NOT NULL CHECK (value IN (
        'Connected',
        'Suspected unconnected',
        'Confirmed unconnected',
        'Unknown'
    )),
    basis TEXT NOT NULL CHECK (basis IN ('map_check', 'field_check')),
    distance_m NUMERIC(12, 2),
    decided_by BIGINT NOT NULL REFERENCES users(id),
    decided_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    is_test BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS habitation_access_habitation_idx
    ON habitation_access (habitation_id, decided_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS habitation_access_pack_app_id_idx
    ON habitation_access (source_pack, app_id) WHERE app_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS assets (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    app_id TEXT,
    source_id TEXT,
    source_pack TEXT,
    department_id BIGINT REFERENCES departments(id),
    name TEXT,
    asset_type TEXT,
    geom geometry(Point, 4326),
    is_test BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS assets_geom_gist ON assets USING gist (geom);
CREATE INDEX IF NOT EXISTS assets_geom_geography
    ON assets USING gist ((geom::geography));
ALTER TABLE assets ADD COLUMN IF NOT EXISTS mandal_id BIGINT REFERENCES mandals(id);
ALTER TABLE assets ADD COLUMN IF NOT EXISTS gp_id BIGINT REFERENCES gram_panchayats(id);
CREATE INDEX IF NOT EXISTS assets_mandal_idx ON assets (mandal_id);
CREATE INDEX IF NOT EXISTS assets_gp_idx ON assets (gp_id);
CREATE UNIQUE INDEX IF NOT EXISTS assets_pack_app_id_idx
    ON assets (source_pack, app_id) WHERE app_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS roads (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    app_id TEXT,
    source_id TEXT,
    source_pack TEXT,
    name TEXT,
    road_type TEXT,
    geom geometry(MultiLineString, 4326),
    length_m NUMERIC(14, 2),
    is_test BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS roads_geom_gist ON roads USING gist (geom);
CREATE INDEX IF NOT EXISTS roads_geom_geography
    ON roads USING gist ((geom::geography));
CREATE UNIQUE INDEX IF NOT EXISTS roads_pack_app_id_idx
    ON roads (source_pack, app_id) WHERE app_id IS NOT NULL;

ALTER TABLE roads ADD CONSTRAINT roads_length_nonnegative
    CHECK (length_m IS NULL OR length_m >= 0);

ALTER TABLE roads ADD COLUMN IF NOT EXISTS mandal_id BIGINT REFERENCES mandals(id);
ALTER TABLE roads ADD COLUMN IF NOT EXISTS gp_id BIGINT REFERENCES gram_panchayats(id);
CREATE INDEX IF NOT EXISTS roads_mandal_idx ON roads (mandal_id);
CREATE INDEX IF NOT EXISTS roads_gp_idx ON roads (gp_id);

ALTER TABLE works ADD COLUMN IF NOT EXISTS uuid_id UUID NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE works ADD COLUMN IF NOT EXISTS app_id TEXT;
ALTER TABLE works ADD COLUMN IF NOT EXISTS source_id TEXT;
ALTER TABLE works ADD COLUMN IF NOT EXISTS source_pack TEXT;
ALTER TABLE works ADD COLUMN IF NOT EXISTS road_id BIGINT REFERENCES roads(id);
ALTER TABLE works ADD COLUMN IF NOT EXISTS asset_id BIGINT REFERENCES assets(id);
ALTER TABLE works ADD COLUMN IF NOT EXISTS doli_status TEXT;
ALTER TABLE works ADD COLUMN IF NOT EXISTS doli_status_source TEXT;
ALTER TABLE works ADD COLUMN IF NOT EXISTS doli_status_source_date DATE;
ALTER TABLE works ADD COLUMN IF NOT EXISTS field_notes TEXT;
ALTER TABLE works ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE works ADD COLUMN IF NOT EXISTS app_status TEXT;
ALTER TABLE works ADD COLUMN IF NOT EXISTS halted_reason TEXT;
ALTER TABLE works ADD COLUMN IF NOT EXISTS action_owner_id BIGINT REFERENCES users(id);

ALTER TABLE works DROP CONSTRAINT IF EXISTS works_one_asset_or_road;
ALTER TABLE works ADD CONSTRAINT works_one_asset_or_road
    CHECK (
        (road_id IS NULL) <> (asset_id IS NULL)
    );

CREATE UNIQUE INDEX IF NOT EXISTS works_uuid_idx ON works (uuid_id);
CREATE UNIQUE INDEX IF NOT EXISTS works_pack_app_id_idx
    ON works (source_pack, app_id) WHERE app_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS works_road_idx ON works (road_id);
CREATE INDEX IF NOT EXISTS works_asset_idx ON works (asset_id);
CREATE INDEX IF NOT EXISTS works_official_idx ON works (is_test);

ALTER TABLE works ALTER COLUMN sanctioned_amount TYPE NUMERIC(14,2)
    USING sanctioned_amount::numeric(14,2);

ALTER TABLE agreements ALTER COLUMN agreement_amount TYPE NUMERIC(14,2)
    USING agreement_amount::numeric(14,2);

ALTER TABLE bills ALTER COLUMN claim_amount TYPE NUMERIC(14,2)
    USING claim_amount::numeric(14,2);
ALTER TABLE bill_events ALTER COLUMN net_amount_passed TYPE NUMERIC(14,2)
    USING net_amount_passed::numeric(14,2);
ALTER TABLE payments ALTER COLUMN amount TYPE NUMERIC(14,2)
    USING amount::numeric(14,2);

ALTER TABLE users ADD COLUMN IF NOT EXISTS uuid_id UUID NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE users ADD COLUMN IF NOT EXISTS app_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS source_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS source_pack TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS users_uuid_idx ON users (uuid_id);
CREATE UNIQUE INDEX IF NOT EXISTS users_pack_app_id_idx
    ON users (source_pack, app_id) WHERE app_id IS NOT NULL;

ALTER TABLE habitations ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE field_reports ADD COLUMN IF NOT EXISTS uuid_id UUID NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE field_reports ADD COLUMN IF NOT EXISTS app_id TEXT;
ALTER TABLE field_reports ADD COLUMN IF NOT EXISTS source_id TEXT;
ALTER TABLE field_reports ADD COLUMN IF NOT EXISTS source_pack TEXT;
ALTER TABLE field_reports ADD COLUMN IF NOT EXISTS client_report_uuid UUID;
ALTER TABLE field_reports ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE field_reports ADD COLUMN IF NOT EXISTS work_status TEXT;
ALTER TABLE field_reports ADD COLUMN IF NOT EXISTS halted_reason TEXT;
ALTER TABLE field_reports ADD COLUMN IF NOT EXISTS action_owner_id BIGINT REFERENCES users(id);

CREATE INDEX IF NOT EXISTS field_reports_gps_geography
    ON field_reports USING gist ((gps::geography));

UPDATE field_reports
SET client_report_uuid = report_uuid
WHERE client_report_uuid IS NULL;

ALTER TABLE field_reports ALTER COLUMN client_report_uuid SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS field_reports_client_uuid_idx
    ON field_reports (client_report_uuid);
CREATE UNIQUE INDEX IF NOT EXISTS field_reports_uuid_idx ON field_reports (uuid_id);

ALTER TABLE field_reports DROP CONSTRAINT IF EXISTS field_reports_halted_reason_check;
ALTER TABLE field_reports ADD CONSTRAINT field_reports_halted_reason_check
    CHECK (
        work_status IS DISTINCT FROM 'Halted'
        OR (halted_reason IS NOT NULL AND action_owner_id IS NOT NULL)
    );

ALTER TABLE field_photos ADD COLUMN IF NOT EXISTS uuid_id UUID NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE field_photos ADD COLUMN IF NOT EXISTS app_id TEXT;
ALTER TABLE field_photos ADD COLUMN IF NOT EXISTS source_id TEXT;
ALTER TABLE field_photos ADD COLUMN IF NOT EXISTS source_pack TEXT;
ALTER TABLE field_photos ADD COLUMN IF NOT EXISTS client_photo_uuid UUID;
ALTER TABLE field_photos ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT false;

UPDATE field_photos
SET client_photo_uuid = phone_photo_uuid
WHERE client_photo_uuid IS NULL;

ALTER TABLE field_photos ALTER COLUMN client_photo_uuid SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS field_photos_client_uuid_idx
    ON field_photos (client_photo_uuid);
CREATE UNIQUE INDEX IF NOT EXISTS field_photos_uuid_idx ON field_photos (uuid_id);

ALTER TABLE photos ADD COLUMN IF NOT EXISTS uuid_id UUID NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE photos ADD COLUMN IF NOT EXISTS app_id TEXT;
ALTER TABLE photos ADD COLUMN IF NOT EXISTS source_id TEXT;
ALTER TABLE photos ADD COLUMN IF NOT EXISTS source_pack TEXT;
ALTER TABLE photos ADD COLUMN IF NOT EXISTS client_photo_uuid UUID;
ALTER TABLE photos ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS photos_uuid_idx ON photos (uuid_id);
CREATE UNIQUE INDEX IF NOT EXISTS photos_pack_app_id_idx
    ON photos (source_pack, app_id) WHERE app_id IS NOT NULL;

ALTER TABLE weekly_reports ADD COLUMN IF NOT EXISTS uuid_id UUID NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE weekly_reports ADD COLUMN IF NOT EXISTS app_id TEXT;
ALTER TABLE weekly_reports ADD COLUMN IF NOT EXISTS source_id TEXT;
ALTER TABLE weekly_reports ADD COLUMN IF NOT EXISTS source_pack TEXT;
ALTER TABLE weekly_reports ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE work_habitations ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE work_habitations DROP CONSTRAINT IF EXISTS work_habitations_pkey;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.work_habitations'::regclass
          AND contype = 'p'
    ) THEN
        ALTER TABLE work_habitations
            ADD PRIMARY KEY (work_id, habitation_id);
    END IF;
END;
$$;

ALTER TABLE officer_assignments ADD COLUMN IF NOT EXISTS uuid_id UUID NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE officer_assignments ADD COLUMN IF NOT EXISTS app_id TEXT;
ALTER TABLE officer_assignments ADD COLUMN IF NOT EXISTS source_id TEXT;
ALTER TABLE officer_assignments ADD COLUMN IF NOT EXISTS source_pack TEXT;
ALTER TABLE officer_assignments ADD COLUMN IF NOT EXISTS role TEXT;
ALTER TABLE officer_assignments ADD COLUMN IF NOT EXISTS valid_from TIMESTAMPTZ;
ALTER TABLE officer_assignments ADD COLUMN IF NOT EXISTS valid_to TIMESTAMPTZ;

UPDATE officer_assignments
SET role = COALESCE(role, 'EA'),
    valid_from = COALESCE(valid_from, created_at)
WHERE role IS NULL OR valid_from IS NULL;

ALTER TABLE officer_assignments ALTER COLUMN role SET NOT NULL;
ALTER TABLE officer_assignments ALTER COLUMN valid_from SET NOT NULL;
ALTER TABLE officer_assignments DROP CONSTRAINT IF EXISTS officer_assignments_valid_range;
ALTER TABLE officer_assignments ADD CONSTRAINT officer_assignments_valid_range
    CHECK (valid_to IS NULL OR valid_to > valid_from);

ALTER TABLE officer_assignments DROP CONSTRAINT IF EXISTS officer_assignments_overlap;
ALTER TABLE officer_assignments
    ADD CONSTRAINT officer_assignments_overlap
    EXCLUDE USING gist (
        work_id WITH =,
        role WITH =,
        tstzrange(valid_from, valid_to, '[)') WITH &&
    )
    WHERE (action = 'GRANT');

CREATE TABLE IF NOT EXISTS viewpoints (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    app_id TEXT,
    source_id TEXT,
    source_pack TEXT,
    work_id BIGINT NOT NULL REFERENCES works(id),
    location geometry(Point, 4326),
    active_from TIMESTAMPTZ NOT NULL DEFAULT now(),
    active_to TIMESTAMPTZ,
    is_test BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS viewpoints_location_gist
    ON viewpoints USING gist (location);
CREATE INDEX IF NOT EXISTS viewpoints_location_geography
    ON viewpoints USING gist ((location::geography));
CREATE UNIQUE INDEX IF NOT EXISTS viewpoints_pack_app_id_idx
    ON viewpoints (source_pack, app_id) WHERE app_id IS NOT NULL;

ALTER TABLE fixed_viewpoints
    ADD COLUMN IF NOT EXISTS uuid_id UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS fixed_viewpoints_uuid_idx
    ON fixed_viewpoints (uuid_id);
CREATE INDEX IF NOT EXISTS fixed_viewpoints_location_geography
    ON fixed_viewpoints USING gist ((location::geography));

CREATE TABLE IF NOT EXISTS photo_checks (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    app_id TEXT,
    source_id TEXT,
    source_pack TEXT,
    photo_id BIGINT NOT NULL REFERENCES field_photos(id),
    check_type TEXT NOT NULL,
    result JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_decisions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    app_id TEXT,
    source_id TEXT,
    source_pack TEXT,
    comparison_id BIGINT,
    work_id BIGINT NOT NULL REFERENCES works(id),
    result TEXT NOT NULL,
    decided_by BIGINT NOT NULL REFERENCES users(id),
    decided_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER immutable_ai_decisions
BEFORE UPDATE OR DELETE ON ai_decisions
FOR EACH ROW EXECUTE FUNCTION reject_append_only_mutation();

CREATE TABLE IF NOT EXISTS review_decisions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    app_id TEXT,
    source_id TEXT,
    source_pack TEXT,
    report_id UUID,
    work_id BIGINT,
    submission_type TEXT,
    submission_id BIGINT,
    decision TEXT,
    comment TEXT,
    decided_by BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE review_decisions ADD COLUMN IF NOT EXISTS report_id UUID;

CREATE UNIQUE INDEX IF NOT EXISTS review_decisions_report_unique
    ON review_decisions (report_id) WHERE report_id IS NOT NULL;

ALTER TABLE field_review_decisions ADD COLUMN IF NOT EXISTS report_id UUID;
UPDATE field_review_decisions
SET report_id = report_uuid
WHERE report_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS field_review_decisions_report_unique
    ON field_review_decisions (report_id) WHERE report_id IS NOT NULL;
CREATE TRIGGER immutable_review_decisions
BEFORE UPDATE OR DELETE ON review_decisions
FOR EACH ROW EXECUTE FUNCTION reject_append_only_mutation();

ALTER TABLE handovers ADD COLUMN IF NOT EXISTS document_reference TEXT;
ALTER TABLE handovers ADD COLUMN IF NOT EXISTS uuid_id UUID NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE handovers ADD COLUMN IF NOT EXISTS app_id TEXT;
ALTER TABLE handovers ADD COLUMN IF NOT EXISTS source_id TEXT;
ALTER TABLE handovers ADD COLUMN IF NOT EXISTS source_pack TEXT;

ALTER TABLE handovers DROP CONSTRAINT IF EXISTS handovers_document_required;
ALTER TABLE handovers ADD CONSTRAINT handovers_document_required
    CHECK (
        decision != 'APPROVED'
        OR (document_reference IS NOT NULL AND transferred_on IS NOT NULL)
    );

CREATE TABLE IF NOT EXISTS status_map (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    app_id TEXT,
    source_id TEXT,
    source_pack TEXT,
    source_text TEXT NOT NULL,
    app_status TEXT,
    agreed_by BIGINT REFERENCES users(id),
    agreed_on DATE,
    is_test BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS status_map_source_text_idx
    ON status_map (source_pack, source_text);

CREATE TABLE IF NOT EXISTS motorable_rules (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    app_id TEXT,
    source_id TEXT,
    source_pack TEXT,
    road_type TEXT,
    motorable BOOLEAN,
    effective_from DATE,
    effective_to DATE,
    agreed_by BIGINT REFERENCES users(id),
    agreed_on DATE,
    is_test BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app_config (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    app_id TEXT,
    source_id TEXT,
    source_pack TEXT,
    key TEXT NOT NULL,
    value_json JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS app_config_key_idx ON app_config (key);

CREATE TABLE IF NOT EXISTS import_batches (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    app_id TEXT,
    source_id TEXT,
    source_pack TEXT,
    filename TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'started'
        CHECK (status IN ('started', 'completed', 'failed')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ,
    created_by BIGINT REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS import_errors (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    app_id TEXT,
    source_id TEXT,
    source_pack TEXT,
    import_batch_id BIGINT REFERENCES import_batches(id),
    source_row JSONB,
    error_type TEXT,
    message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS jurisdictions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    app_id TEXT,
    source_id TEXT,
    source_pack TEXT,
    user_id BIGINT NOT NULL REFERENCES users(id),
    mandal_id BIGINT REFERENCES mandals(id),
    gp_id BIGINT REFERENCES gram_panchayats(id),
    valid_from TIMESTAMPTZ NOT NULL DEFAULT now(),
    valid_to TIMESTAMPTZ,
    is_test BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((mandal_id IS NULL) <> (gp_id IS NULL)),
    CHECK (valid_to IS NULL OR valid_to > valid_from)
);

CREATE TABLE IF NOT EXISTS sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    uuid_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    app_id TEXT,
    source_id TEXT,
    source_pack TEXT,
    user_id BIGINT NOT NULL REFERENCES users(id),
    refresh_token_hash CHAR(64) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS corrections (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    app_id TEXT,
    source_id TEXT,
    source_pack TEXT,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    field_name TEXT NOT NULL,
    old_value JSONB,
    new_value JSONB,
    reason TEXT NOT NULL,
    corrected_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER immutable_corrections
BEFORE UPDATE OR DELETE ON corrections
FOR EACH ROW EXECUTE FUNCTION reject_append_only_mutation();

CREATE TRIGGER immutable_audit_log
BEFORE UPDATE OR DELETE ON audit_log
FOR EACH ROW EXECUTE FUNCTION reject_append_only_mutation();

CREATE OR REPLACE VIEW missing_halted_actions AS
SELECT w.uuid_id,
       w.id::text AS work_id,
       w.source_id,
       w.source_status,
       w.halted_reason,
       w.action_owner_id
FROM works w
WHERE w.is_test = false
  AND lower(COALESCE(w.source_status, '')) IN (
      'halted',
      'halted / stopped',
      'stopped'
  )
  AND (w.halted_reason IS NULL OR w.action_owner_id IS NULL);

CREATE OR REPLACE VIEW unmapped_source_status AS
SELECT w.uuid_id,
       w.id::text AS work_id,
       w.source_id,
       w.source_status,
       w.is_test
FROM works w
WHERE w.source_status IS NOT NULL
  AND NOT EXISTS (
      SELECT 1
      FROM status_map sm
      WHERE sm.source_pack IS NOT DISTINCT FROM w.source_pack
        AND sm.source_text = w.source_status
        AND sm.app_status IS NOT NULL
  );
