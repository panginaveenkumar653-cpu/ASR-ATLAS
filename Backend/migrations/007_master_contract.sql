ALTER TABLE roles DROP CONSTRAINT IF EXISTS roles_code_check;

ALTER TABLE roles
    ADD CONSTRAINT roles_code_check
    CHECK (code IN (
        'ADMIN',
        'FIELD_OFFICER',
        'APPROVER',
        'EA',
        'AE_AEE',
        'DEE',
        'EE',
        'DISTRICT_OFFICER'
    ));

INSERT INTO roles (code)
VALUES ('EA'), ('AE_AEE'), ('DEE'), ('EE'), ('DISTRICT_OFFICER')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS habitation_proposals (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proposal_uuid UUID NOT NULL UNIQUE,
    name TEXT,
    mandal_id BIGINT REFERENCES mandals(id),
    gp_id BIGINT REFERENCES gram_panchayats(id),
    location geometry(Point, 4326),
    reason TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    proposed_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS habitation_proposals_gp_idx
    ON habitation_proposals (gp_id, id DESC);
CREATE INDEX IF NOT EXISTS habitation_proposals_status_idx
    ON habitation_proposals (status, id DESC);

CREATE TABLE IF NOT EXISTS proposal_decisions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proposal_id BIGINT NOT NULL REFERENCES habitation_proposals(id),
    decision TEXT NOT NULL CHECK (decision IN ('APPROVED', 'REJECTED')),
    reason TEXT,
    decided_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS proposal_decisions_proposal_idx
    ON proposal_decisions (proposal_id, id DESC);

CREATE TABLE IF NOT EXISTS habitation_access_decisions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    habitation_id BIGINT NOT NULL REFERENCES habitations(id),
    access TEXT NOT NULL CHECK (access IN (
        'Connected',
        'Suspected unconnected',
        'Confirmed unconnected',
        'Unknown'
    )),
    gps geometry(Point, 4326),
    distance_m NUMERIC(10, 2),
    reason TEXT,
    decided_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS habitation_access_decisions_habitation_idx
    ON habitation_access_decisions (habitation_id, id DESC);

CREATE TABLE IF NOT EXISTS damage_repair_verifications (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    damage_record_id BIGINT NOT NULL REFERENCES damage_records(id),
    repair_submission_id BIGINT REFERENCES damage_repair_submissions(id),
    verified BOOLEAN NOT NULL,
    reason TEXT,
    verified_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS damage_repair_verifications_damage_idx
    ON damage_repair_verifications (damage_record_id, id DESC);

CREATE TABLE IF NOT EXISTS data_quality_decisions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    check_name TEXT NOT NULL,
    record_id TEXT NOT NULL,
    decision TEXT NOT NULL CHECK (decision IN ('CONFIRMED', 'REJECTED', 'NEEDS_REVIEW')),
    reason TEXT,
    decided_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS data_quality_decisions_record_idx
    ON data_quality_decisions (check_name, record_id, id DESC);

CREATE TABLE IF NOT EXISTS issue_closures (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    issue_id BIGINT NOT NULL REFERENCES issues(id),
    closure_proof_file_id BIGINT REFERENCES work_files(id),
    reason TEXT,
    closed_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS issue_closures_issue_idx
    ON issue_closures (issue_id, id DESC);

CREATE TRIGGER immutable_proposal_decisions
BEFORE UPDATE OR DELETE ON proposal_decisions
FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();

CREATE TRIGGER immutable_habitation_access_decisions
BEFORE UPDATE OR DELETE ON habitation_access_decisions
FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();

CREATE TRIGGER immutable_damage_repair_verifications
BEFORE UPDATE OR DELETE ON damage_repair_verifications
FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();

CREATE TRIGGER immutable_data_quality_decisions
BEFORE UPDATE OR DELETE ON data_quality_decisions
FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();

CREATE TRIGGER immutable_issue_closures
BEFORE UPDATE OR DELETE ON issue_closures
FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();
