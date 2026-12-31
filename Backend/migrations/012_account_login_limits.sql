ALTER TABLE login_failures
    ADD COLUMN IF NOT EXISTS account_hash CHAR(64);

CREATE INDEX IF NOT EXISTS login_failures_account_time_idx
    ON login_failures (account_hash, failed_at DESC)
    WHERE account_hash IS NOT NULL;
