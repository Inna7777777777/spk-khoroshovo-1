-- New memberships must not inherit an assumed confirmation.
-- Existing rows are intentionally not rewritten; their evidence must be reviewed separately.
ALTER TABLE "CooperativeMembership"
  ALTER COLUMN "entryObligationsCleared" SET DEFAULT false;
