CREATE TYPE "ConsentOperatorKind" AS ENUM ('SPK', 'SNT');
CREATE TYPE "ConsentConfigStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

CREATE TABLE "ConsentOperatorProfile" (
  "id" TEXT NOT NULL,
  "operatorKind" "ConsentOperatorKind" NOT NULL,
  "legalName" TEXT NOT NULL,
  "inn" TEXT NOT NULL,
  "ogrn" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "contact" TEXT NOT NULL,
  "responsible" TEXT NOT NULL,
  "responsibleBasis" TEXT NOT NULL,
  "policyVersion" TEXT NOT NULL,
  "policyUrl" TEXT NOT NULL,
  "status" "ConsentConfigStatus" NOT NULL DEFAULT 'DRAFT',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ConsentOperatorProfile_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ConsentOperatorProfile_operatorKind_key" ON "ConsentOperatorProfile"("operatorKind");

CREATE TABLE "ConsentPurpose" (
  "id" TEXT NOT NULL,
  "operatorKind" "ConsentOperatorKind" NOT NULL,
  "code" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "dataCategories" TEXT[] NOT NULL,
  "operations" TEXT[] NOT NULL,
  "processingMethods" TEXT[] NOT NULL,
  "legalBasis" TEXT NOT NULL,
  "recipients" TEXT NOT NULL,
  "retention" TEXT NOT NULL,
  "consentTerm" TEXT NOT NULL,
  "withdrawalMethod" TEXT NOT NULL,
  "simpleElectronicAllowed" BOOLEAN NOT NULL DEFAULT false,
  "consentText" TEXT NOT NULL,
  "status" "ConsentConfigStatus" NOT NULL DEFAULT 'DRAFT',
  "approvedById" TEXT,
  "approvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ConsentPurpose_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ConsentPurpose_operatorKind_code_version_key" ON "ConsentPurpose"("operatorKind", "code", "version");
CREATE INDEX "ConsentPurpose_operatorKind_status_idx" ON "ConsentPurpose"("operatorKind", "status");
ALTER TABLE "ConsentPurpose" ADD CONSTRAINT "ConsentPurpose_operatorKind_fkey" FOREIGN KEY ("operatorKind") REFERENCES "ConsentOperatorProfile"("operatorKind") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "ConsentRecord" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "operatorKind" "ConsentOperatorKind" NOT NULL,
  "purposeId" TEXT NOT NULL,
  "purposeCode" TEXT NOT NULL,
  "purposeVersion" TEXT NOT NULL,
  "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "source" TEXT NOT NULL DEFAULT 'personal_cabinet',
  "evidenceSnapshot" JSONB NOT NULL,
  "ip" TEXT,
  "userAgent" TEXT,
  CONSTRAINT "ConsentRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ConsentRecord_userId_operatorKind_acceptedAt_idx" ON "ConsentRecord"("userId", "operatorKind", "acceptedAt");
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_purposeId_fkey" FOREIGN KEY ("purposeId") REFERENCES "ConsentPurpose"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "ConsentWithdrawal" (
  "id" TEXT NOT NULL,
  "consentRecordId" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "withdrawnAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reason" TEXT,
  "ip" TEXT,
  CONSTRAINT "ConsentWithdrawal_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ConsentWithdrawal_consentRecordId_key" ON "ConsentWithdrawal"("consentRecordId");
CREATE INDEX "ConsentWithdrawal_actorUserId_withdrawnAt_idx" ON "ConsentWithdrawal"("actorUserId", "withdrawnAt");
ALTER TABLE "ConsentWithdrawal" ADD CONSTRAINT "ConsentWithdrawal_consentRecordId_fkey" FOREIGN KEY ("consentRecordId") REFERENCES "ConsentRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ConsentWithdrawal" ADD CONSTRAINT "ConsentWithdrawal_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION prevent_consent_evidence_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'consent evidence is append-only: % is forbidden', TG_OP
    USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER "ConsentRecord_immutable"
BEFORE UPDATE OR DELETE ON "ConsentRecord"
FOR EACH ROW EXECUTE FUNCTION prevent_consent_evidence_mutation();
CREATE TRIGGER "ConsentRecord_no_truncate"
BEFORE TRUNCATE ON "ConsentRecord"
FOR EACH STATEMENT EXECUTE FUNCTION prevent_consent_evidence_mutation();
CREATE TRIGGER "ConsentWithdrawal_immutable"
BEFORE UPDATE OR DELETE ON "ConsentWithdrawal"
FOR EACH ROW EXECUTE FUNCTION prevent_consent_evidence_mutation();
CREATE TRIGGER "ConsentWithdrawal_no_truncate"
BEFORE TRUNCATE ON "ConsentWithdrawal"
FOR EACH STATEMENT EXECUTE FUNCTION prevent_consent_evidence_mutation();
