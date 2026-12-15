-- Eligibility is frozen when the meeting snapshot is created.
-- Inserts remain allowed; updates, deletes and truncation are rejected.
CREATE OR REPLACE FUNCTION prevent_meeting_eligibility_snapshot_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'MeetingEligibilitySnapshot is immutable: % is forbidden', TG_OP
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER trg_meeting_eligibility_snapshot_immutable
BEFORE UPDATE OR DELETE ON "MeetingEligibilitySnapshot"
FOR EACH ROW
EXECUTE FUNCTION prevent_meeting_eligibility_snapshot_mutation();

CREATE TRIGGER trg_meeting_eligibility_snapshot_immutable_truncate
BEFORE TRUNCATE ON "MeetingEligibilitySnapshot"
FOR EACH STATEMENT
EXECUTE FUNCTION prevent_meeting_eligibility_snapshot_mutation();
