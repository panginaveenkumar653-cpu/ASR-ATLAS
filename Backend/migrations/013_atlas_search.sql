CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE roads
    ADD COLUMN IF NOT EXISTS duplicate_line BOOLEAN;

ALTER TABLE import_batches
    ADD COLUMN IF NOT EXISTS release_version TEXT,
    ADD COLUMN IF NOT EXISTS cut_off_date DATE,
    ADD COLUMN IF NOT EXISTS file_sha256 CHAR(64);

CREATE INDEX IF NOT EXISTS mandals_name_trgm_idx
    ON mandals USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS gram_panchayats_name_trgm_idx
    ON gram_panchayats USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS habitations_name_trgm_idx
    ON habitations USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS habitations_source_id_trgm_idx
    ON habitations USING gin (source_id gin_trgm_ops);
CREATE INDEX IF NOT EXISTS habitations_app_id_trgm_idx
    ON habitations USING gin (app_id gin_trgm_ops);
CREATE INDEX IF NOT EXISTS roads_name_trgm_idx
    ON roads USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS roads_source_id_trgm_idx
    ON roads USING gin (source_id gin_trgm_ops);
CREATE INDEX IF NOT EXISTS roads_app_id_trgm_idx
    ON roads USING gin (app_id gin_trgm_ops);
CREATE INDEX IF NOT EXISTS assets_name_trgm_idx
    ON assets USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS assets_source_id_trgm_idx
    ON assets USING gin (source_id gin_trgm_ops);
CREATE INDEX IF NOT EXISTS assets_app_id_trgm_idx
    ON assets USING gin (app_id gin_trgm_ops);
CREATE INDEX IF NOT EXISTS works_name_trgm_idx
    ON works USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS works_number_trgm_idx
    ON works USING gin (work_number gin_trgm_ops);
CREATE INDEX IF NOT EXISTS works_source_id_trgm_idx
    ON works USING gin (source_id gin_trgm_ops);
CREATE INDEX IF NOT EXISTS works_app_id_trgm_idx
    ON works USING gin (app_id gin_trgm_ops);
