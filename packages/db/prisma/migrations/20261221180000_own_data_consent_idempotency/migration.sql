-- Prevent two simultaneously active consent records for the same person and version.
-- Existing rows are preserved; if legacy duplicates exist, stop for explicit review.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "OfficialPersonalDataConsent"
    WHERE "withdrawnAt" IS NULL
    GROUP BY "userId", "version"
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot enforce active consent uniqueness: duplicate active consent rows exist; reconcile explicitly first.';
  END IF;
END $$;

CREATE UNIQUE INDEX "OfficialPersonalDataConsent_one_active_per_user_version_idx"
  ON "OfficialPersonalDataConsent" ("userId", "version")
  WHERE "withdrawnAt" IS NULL;
