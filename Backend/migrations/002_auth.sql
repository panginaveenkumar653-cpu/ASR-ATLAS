CREATE TABLE IF NOT EXISTS roles (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code TEXT NOT NULL UNIQUE
        CHECK (code IN ('ADMIN', 'FIELD_OFFICER', 'APPROVER')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO roles (code)
VALUES ('ADMIN'), ('FIELD_OFFICER'), ('APPROVER')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS users (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email TEXT NOT NULL,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role_id BIGINT NOT NULL REFERENCES roles(id),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx
    ON users (lower(email));

CREATE TABLE IF NOT EXISTS user_assignments (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id),
    mandal_id BIGINT REFERENCES mandals(id),
    gp_id BIGINT REFERENCES gram_panchayats(id),
    action TEXT NOT NULL CHECK (action IN ('GRANT', 'REVOKE')),
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((mandal_id IS NULL) <> (gp_id IS NULL))
);

CREATE INDEX IF NOT EXISTS user_assignments_user_history_idx
    ON user_assignments (user_id, id DESC);
CREATE INDEX IF NOT EXISTS user_assignments_mandal_history_idx
    ON user_assignments (user_id, mandal_id, id DESC)
    WHERE mandal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS user_assignments_gp_history_idx
    ON user_assignments (user_id, gp_id, id DESC)
    WHERE gp_id IS NOT NULL;
