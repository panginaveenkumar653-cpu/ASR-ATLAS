ALTER TABLE refresh_tokens
    ADD COLUMN IF NOT EXISTS replacement_ciphertext TEXT;
ALTER TABLE refresh_tokens
    ADD COLUMN IF NOT EXISTS grace_expires_at TIMESTAMPTZ;
