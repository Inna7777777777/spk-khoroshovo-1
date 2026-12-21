CREATE TYPE "RoleEvidenceType" AS ENUM ('ORIGINAL', 'CERTIFIED_COPY');

ALTER TABLE "RoleAppointment"
  ADD COLUMN "evidenceType" "RoleEvidenceType",
  ADD COLUMN "evidenceCheckedAt" TIMESTAMP(3);

ALTER TABLE "RoleAppointment"
  ADD CONSTRAINT "RoleAppointment_approved_evidence_check"
  CHECK (
    "status" NOT IN ('AWAITING_CONFIRMATION', 'APPROVED')
    OR ("evidenceType" IS NOT NULL AND "evidenceCheckedAt" IS NOT NULL AND "reviewedById" IS NOT NULL)
  );
