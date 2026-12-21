-- Add auditable documentary confirmation of cooperative offices.
CREATE TYPE "RoleAppointmentStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'REVOKED');
CREATE TABLE "RoleAppointment" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" "RoleCode" NOT NULL,
  "status" "RoleAppointmentStatus" NOT NULL DEFAULT 'PENDING',
  "basisDocument" TEXT NOT NULL,
  "protocolDate" TIMESTAMP(3) NOT NULL,
  "validFrom" TIMESTAMP(3) NOT NULL,
  "validTo" TIMESTAMP(3) NOT NULL,
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  "reviewedById" TEXT,
  "reviewNote" TEXT,
  CONSTRAINT "RoleAppointment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RoleAppointment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "RoleAppointment_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "RoleAppointment_valid_dates_check" CHECK ("validTo" >= "validFrom"),
  CONSTRAINT "RoleAppointment_basis_document_check" CHECK (length(trim("basisDocument")) > 0)
);
CREATE INDEX "RoleAppointment_userId_role_status_validFrom_validTo_idx" ON "RoleAppointment"("userId", "role", "status", "validFrom", "validTo");
CREATE INDEX "RoleAppointment_status_submittedAt_idx" ON "RoleAppointment"("status", "submittedAt");

-- Preserve admission evidence when a later exit/exclusion decision is recorded.
ALTER TABLE "CooperativeMembership" ADD COLUMN "exitProtocolRef" TEXT;

-- A person may have only one active cooperative-membership record.
-- Abort without changing existing rows if legacy duplicates need reconciliation.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "CooperativeMembership"
    WHERE "status" = 'ACTIVE'
    GROUP BY "userId"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot create active-membership unique index: duplicate ACTIVE CooperativeMembership rows exist; reconcile them explicitly first.';
  END IF;
END $$;
CREATE UNIQUE INDEX "CooperativeMembership_one_active_per_user_idx"
  ON "CooperativeMembership"("userId") WHERE "status" = 'ACTIVE';
