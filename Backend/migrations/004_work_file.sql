CREATE TABLE IF NOT EXISTS habitations (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    gram_panchayat_id BIGINT REFERENCES gram_panchayats(id)
);

CREATE INDEX IF NOT EXISTS habitations_gp_idx
    ON habitations (gram_panchayat_id);

CREATE TABLE IF NOT EXISTS departments (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL,
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS work_types (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL,
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS grants (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL,
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS contractors (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT,
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS agreements (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    agreement_number TEXT,
    contractor_id BIGINT REFERENCES contractors(id),
    agreement_amount NUMERIC(15, 2) CHECK (agreement_amount >= 0),
    signed_on DATE,
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS works (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_number TEXT,
    name TEXT,
    department_id BIGINT REFERENCES departments(id),
    work_type_id BIGINT REFERENCES work_types(id),
    grant_id BIGINT REFERENCES grants(id),
    agreement_id BIGINT REFERENCES agreements(id),
    contractor_id BIGINT REFERENCES contractors(id),
    sanctioned_amount NUMERIC(15, 2) CHECK (sanctioned_amount >= 0),
    work_year INTEGER,
    original_target_date DATE,
    source_status TEXT,
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS works_work_number_idx
    ON works (work_number)
    WHERE work_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS works_department_idx ON works (department_id);
CREATE INDEX IF NOT EXISTS works_type_idx ON works (work_type_id);
CREATE INDEX IF NOT EXISTS works_grant_idx ON works (grant_id);
CREATE INDEX IF NOT EXISTS works_contractor_idx ON works (contractor_id);
CREATE INDEX IF NOT EXISTS works_year_idx ON works (work_year);
CREATE INDEX IF NOT EXISTS works_status_idx ON works (source_status);

CREATE TABLE IF NOT EXISTS work_habitations (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_id BIGINT NOT NULL REFERENCES works(id),
    habitation_id BIGINT NOT NULL REFERENCES habitations(id),
    action TEXT NOT NULL CHECK (action IN ('LINK', 'UNLINK')),
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS work_habitations_history_idx
    ON work_habitations (work_id, habitation_id, id DESC);
CREATE INDEX IF NOT EXISTS work_habitations_habitation_idx
    ON work_habitations (habitation_id, id DESC);

CREATE TABLE IF NOT EXISTS officer_assignments (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_id BIGINT NOT NULL REFERENCES works(id),
    user_id BIGINT NOT NULL REFERENCES users(id),
    action TEXT NOT NULL CHECK (action IN ('GRANT', 'REVOKE')),
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS officer_assignments_history_idx
    ON officer_assignments (work_id, user_id, id DESC);
CREATE INDEX IF NOT EXISTS officer_assignments_user_idx
    ON officer_assignments (user_id, work_id, id DESC);

CREATE TABLE IF NOT EXISTS work_updates (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_id BIGINT NOT NULL REFERENCES works(id),
    progress_percent NUMERIC(5, 2)
        CHECK (progress_percent IS NULL OR progress_percent BETWEEN 0 AND 100),
    field_status TEXT,
    doli_status TEXT,
    notes TEXT,
    submitted_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS work_updates_work_idx
    ON work_updates (work_id, id DESC);

CREATE TABLE IF NOT EXISTS weekly_reports (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_id BIGINT NOT NULL REFERENCES works(id),
    period_start DATE,
    period_end DATE,
    report_text TEXT NOT NULL,
    submitted_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (
        period_start IS NULL
        OR period_end IS NULL
        OR period_end >= period_start
    )
);

CREATE INDEX IF NOT EXISTS weekly_reports_work_idx
    ON weekly_reports (work_id, id DESC);

CREATE TABLE IF NOT EXISTS bills (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_id BIGINT NOT NULL REFERENCES works(id),
    claim_amount NUMERIC(15, 2) NOT NULL CHECK (claim_amount >= 0),
    bill_reference TEXT,
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS bills_work_idx ON bills (work_id, id DESC);

CREATE TABLE IF NOT EXISTS bill_events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    bill_id BIGINT NOT NULL REFERENCES bills(id),
    state TEXT NOT NULL CHECK (state IN ('DRAFT', 'SUBMITTED', 'CERTIFIED', 'REJECTED')),
    net_amount_passed NUMERIC(15, 2) CHECK (net_amount_passed >= 0),
    comment TEXT,
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((state = 'CERTIFIED') = (net_amount_passed IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS bill_events_history_idx
    ON bill_events (bill_id, id DESC);

CREATE TABLE IF NOT EXISTS payments (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    bill_id BIGINT NOT NULL REFERENCES bills(id),
    amount NUMERIC(15, 2) NOT NULL CHECK (amount >= 0),
    paid_on DATE,
    payment_reference TEXT,
    recorded_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payments_bill_idx ON payments (bill_id, id);

CREATE TABLE IF NOT EXISTS bill_holding_events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    bill_id BIGINT NOT NULL REFERENCES bills(id),
    desk TEXT,
    bottleneck TEXT,
    action_owner_id BIGINT REFERENCES users(id),
    due_date DATE,
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS bill_holding_events_bill_idx
    ON bill_holding_events (bill_id, id DESC);

CREATE TABLE IF NOT EXISTS work_files (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_id BIGINT NOT NULL REFERENCES works(id),
    object_key TEXT NOT NULL UNIQUE,
    original_filename TEXT NOT NULL,
    media_type TEXT NOT NULL CHECK (media_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
    size_bytes BIGINT NOT NULL CHECK (size_bytes BETWEEN 1 AND 26214400),
    category TEXT NOT NULL CHECK (category IN ('PHOTO', 'REPORT', 'CLOSURE_PROOF')),
    uploaded_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS work_files_work_idx ON work_files (work_id, id DESC);

ALTER TABLE weekly_reports
    ADD COLUMN IF NOT EXISTS work_file_id BIGINT REFERENCES work_files(id);

CREATE TABLE IF NOT EXISTS photos (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_id BIGINT NOT NULL REFERENCES works(id),
    work_file_id BIGINT NOT NULL UNIQUE REFERENCES work_files(id),
    captured_at TIMESTAMPTZ,
    uploaded_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS photos_work_idx ON photos (work_id, id DESC);

CREATE TABLE IF NOT EXISTS ai_comparisons (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_id BIGINT NOT NULL REFERENCES works(id),
    input_file_ids JSONB,
    result JSONB,
    status TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_comparisons_work_idx
    ON ai_comparisons (work_id, id DESC);

CREATE TABLE IF NOT EXISTS review_decisions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_id BIGINT NOT NULL REFERENCES works(id),
    submission_type TEXT NOT NULL
        CHECK (submission_type IN ('WORK_UPDATE', 'WEEKLY_REPORT', 'DAMAGE_REPAIR')),
    submission_id BIGINT NOT NULL,
    decision TEXT NOT NULL CHECK (decision IN ('APPROVED', 'REJECTED')),
    comment TEXT,
    decided_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS review_decisions_submission_idx
    ON review_decisions (submission_type, submission_id, id DESC);
CREATE INDEX IF NOT EXISTS review_decisions_work_idx
    ON review_decisions (work_id, id DESC);

CREATE TABLE IF NOT EXISTS damage_records (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_id BIGINT NOT NULL REFERENCES works(id),
    stretch TEXT,
    passability TEXT,
    owner_user_id BIGINT REFERENCES users(id),
    deadline DATE,
    damage_cost NUMERIC(15, 2) CHECK (damage_cost >= 0),
    reported_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS damage_records_work_idx
    ON damage_records (work_id, id DESC);

CREATE TABLE IF NOT EXISTS damage_repair_submissions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    damage_record_id BIGINT NOT NULL REFERENCES damage_records(id),
    description TEXT NOT NULL,
    proof_file_id BIGINT REFERENCES work_files(id),
    submitted_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS damage_repair_submissions_damage_idx
    ON damage_repair_submissions (damage_record_id, id DESC);

CREATE TABLE IF NOT EXISTS extensions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_id BIGINT NOT NULL REFERENCES works(id),
    requested_target_date DATE NOT NULL,
    reason TEXT NOT NULL,
    requested_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS extensions_work_idx
    ON extensions (work_id, id DESC);

CREATE TABLE IF NOT EXISTS extension_decisions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    extension_id BIGINT NOT NULL REFERENCES extensions(id),
    decision TEXT NOT NULL CHECK (decision IN ('APPROVED', 'REJECTED')),
    approved_target_date DATE,
    decided_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((decision = 'APPROVED') = (approved_target_date IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS extension_decisions_history_idx
    ON extension_decisions (extension_id, id DESC);

CREATE TABLE IF NOT EXISTS handover_requests (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_id BIGINT NOT NULL REFERENCES works(id),
    notes TEXT,
    requested_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS handover_requests_work_idx
    ON handover_requests (work_id, id DESC);

CREATE TABLE IF NOT EXISTS handovers (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id BIGINT NOT NULL REFERENCES handover_requests(id),
    decision TEXT NOT NULL CHECK (decision IN ('APPROVED', 'REJECTED')),
    transferred_on DATE,
    proof_file_id BIGINT REFERENCES work_files(id),
    decided_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (
        decision != 'APPROVED'
        OR (transferred_on IS NOT NULL AND proof_file_id IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS handovers_request_idx
    ON handovers (request_id, id DESC);

CREATE TABLE IF NOT EXISTS issues (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_id BIGINT NOT NULL REFERENCES works(id),
    title TEXT NOT NULL,
    description TEXT,
    owner_user_id BIGINT REFERENCES users(id),
    due_date DATE,
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS issues_work_idx ON issues (work_id, id DESC);

CREATE TABLE IF NOT EXISTS actions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    issue_id BIGINT NOT NULL REFERENCES issues(id),
    description TEXT NOT NULL,
    owner_user_id BIGINT REFERENCES users(id),
    due_date DATE,
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS actions_issue_idx ON actions (issue_id, id DESC);

CREATE TABLE IF NOT EXISTS action_closures (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    action_id BIGINT NOT NULL REFERENCES actions(id),
    proof_file_id BIGINT REFERENCES work_files(id),
    closed_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS action_closures_action_idx
    ON action_closures (action_id, id DESC);

DO $$
DECLARE
    table_name TEXT;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'user_assignments',
        'audit_log',
        'corrections',
        'work_habitations',
        'officer_assignments',
        'work_updates',
        'weekly_reports',
        'bills',
        'bill_events',
        'payments',
        'bill_holding_events',
        'work_files',
        'photos',
        'ai_comparisons',
        'review_decisions',
        'damage_records',
        'damage_repair_submissions',
        'extension_decisions',
        'handovers',
        'action_closures'
    ]
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS immutable_history ON %I', table_name);
        EXECUTE format(
            'CREATE TRIGGER immutable_history
             BEFORE UPDATE OR DELETE ON %I
             FOR EACH ROW EXECUTE FUNCTION reject_history_mutation()',
            table_name
        );
    END LOOP;
END;
$$;
