-- Enforce the invariant that at most one account can hold the technical ADMIN role.
-- Fail closed with an explicit diagnostic if legacy data already contains duplicates.
DO $$
DECLARE admin_count integer;
BEGIN
  SELECT count(*) INTO admin_count
  FROM "UserRole"
  WHERE "role" = 'ADMIN';

  IF admin_count > 1 THEN
    RAISE EXCEPTION 'Cannot enforce single ADMIN role: % ADMIN assignments already exist. Reconcile accounts before applying this migration.', admin_count;
  END IF;
END $$;

CREATE UNIQUE INDEX "UserRole_single_ADMIN_role"
  ON "UserRole" ("role")
  WHERE "role" = 'ADMIN';
