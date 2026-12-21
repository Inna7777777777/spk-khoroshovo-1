-- Serialize appointment decisions at the database boundary.
-- No existing appointment or role history is deleted or rewritten.
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE UNIQUE INDEX "RoleAppointment_one_pending_per_user_role_idx"
  ON "RoleAppointment" ("userId", "role")
  WHERE "status" = 'PENDING';

ALTER TABLE "RoleAppointment"
  ADD CONSTRAINT "RoleAppointment_no_overlapping_approved_term_per_user_role"
  EXCLUDE USING gist (
    "userId" WITH =,
    "role" WITH =,
    tsrange("validFrom", "validTo", '[]') WITH &&
  )
  WHERE ("status" = 'APPROVED');

ALTER TABLE "RoleAppointment"
  ADD CONSTRAINT "RoleAppointment_single_chairman_or_admin_term"
  EXCLUDE USING gist (
    "role" WITH =,
    tsrange("validFrom", "validTo", '[]') WITH &&
  )
  WHERE ("status" = 'APPROVED' AND "role" IN ('CHAIRMAN', 'ADMIN'));
