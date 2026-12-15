-- Add UNKNOWN without rewriting existing land-right records.
ALTER TYPE "LandRightKind" ADD VALUE 'UNKNOWN';

-- Prevent mutation of audit history. Inserts remain allowed.
CREATE OR REPLACE FUNCTION prevent_audit_logs_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only: % is forbidden', TG_OP
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER trg_audit_logs_immutable
BEFORE UPDATE OR DELETE ON "audit_logs"
FOR EACH ROW
EXECUTE FUNCTION prevent_audit_logs_mutation();

-- Row triggers do not fire for TRUNCATE, so block it separately as well.
CREATE TRIGGER trg_audit_logs_immutable_truncate
BEFORE TRUNCATE ON "audit_logs"
FOR EACH STATEMENT
EXECUTE FUNCTION prevent_audit_logs_mutation();
