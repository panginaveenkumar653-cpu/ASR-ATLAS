ALTER TABLE bills
    ADD COLUMN IF NOT EXISTS payments_known BOOLEAN NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION allow_bill_payment_knowledge_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'UPDATE'
       AND NEW.payments_known = true
       AND (to_jsonb(OLD) - 'payments_known') = (to_jsonb(NEW) - 'payments_known') THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Bill history is append-only except for confirming payment completeness'
        USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS immutable_history ON bills;
UPDATE bills b
SET payments_known = true
WHERE EXISTS (
    SELECT 1 FROM payments p WHERE p.bill_id = b.id
);
CREATE TRIGGER confirm_bill_payment_knowledge_only
BEFORE UPDATE OR DELETE ON bills
FOR EACH ROW EXECUTE FUNCTION allow_bill_payment_knowledge_update();

ALTER TABLE handovers DROP CONSTRAINT IF EXISTS handovers_check;
ALTER TABLE handovers DROP CONSTRAINT IF EXISTS handovers_document_required;
ALTER TABLE handovers
    ADD CONSTRAINT handovers_document_required
    CHECK (
        decision != 'APPROVED'
        OR (
            document_reference IS NOT NULL
            AND btrim(document_reference) <> ''
            AND transferred_on IS NOT NULL
        )
    ) NOT VALID;

CREATE OR REPLACE FUNCTION allow_officer_assignment_close()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'UPDATE'
       AND OLD.valid_to IS NULL
       AND NEW.valid_to IS NOT NULL
       AND (to_jsonb(OLD) - 'valid_to') = (to_jsonb(NEW) - 'valid_to') THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Officer assignment history is append-only except for closing an active assignment'
        USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS immutable_history ON officer_assignments;
CREATE TRIGGER close_officer_assignment_only
BEFORE UPDATE OR DELETE ON officer_assignments
FOR EACH ROW EXECUTE FUNCTION allow_officer_assignment_close();
