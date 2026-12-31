ALTER TABLE refresh_token_families
    DROP CONSTRAINT IF EXISTS refresh_token_families_client_type_check;

ALTER TABLE refresh_token_families
    ADD CONSTRAINT refresh_token_families_client_type_check
    CHECK (client_type IN ('web', 'android', 'field'));
