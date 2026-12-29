-- Preserve elected audit commission authority beyond the planned two-year term.
-- The term ends only when a successor commission is recorded or the appointment is explicitly revoked.
CREATE TABLE "AuditCommissionTerm" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "protocolRef" TEXT NOT NULL,
  "electedAt" TIMESTAMP(3) NOT NULL,
  "termEndsAt" TIMESTAMP(3) NOT NULL,
  "endedAt" TIMESTAMP(3),
  CONSTRAINT "AuditCommissionTerm_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AuditCommissionTerm_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AuditCommissionTerm_userId_protocolRef_electedAt_key"
  ON "AuditCommissionTerm"("userId", "protocolRef", "electedAt");
CREATE INDEX "AuditCommissionTerm_electedAt_endedAt_idx"
  ON "AuditCommissionTerm"("electedAt", "endedAt");

-- Backfill already-approved AUDITOR appointments so existing elected commission members
-- do not lose access merely because their RoleAppointment.validTo date has passed.
INSERT INTO "AuditCommissionTerm" ("id", "userId", "protocolRef", "electedAt", "termEndsAt", "endedAt")
SELECT DISTINCT ON ("userId", "basisDocument", "protocolDate")
  'audit-term-' || md5("userId" || ':' || "basisDocument" || ':' || "protocolDate"::text),
  "userId", "basisDocument", "protocolDate", "validTo", NULL
FROM "RoleAppointment"
WHERE "role" = 'AUDITOR' AND "status" = 'APPROVED'
  AND "protocolDate" = (SELECT MAX("protocolDate") FROM "RoleAppointment" WHERE "role" = 'AUDITOR' AND "status" = 'APPROVED')
ORDER BY "userId", "basisDocument", "protocolDate", "submittedAt" DESC;
