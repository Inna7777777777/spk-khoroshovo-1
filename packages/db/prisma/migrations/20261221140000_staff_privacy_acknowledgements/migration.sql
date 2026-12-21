CREATE TYPE "StaffAcknowledgementType" AS ENUM ('PDN_POLICY', 'CONFIDENTIALITY');

CREATE TABLE "StaffAcknowledgement" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "type" "StaffAcknowledgementType" NOT NULL,
  "version" TEXT NOT NULL,
  "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "source" TEXT NOT NULL DEFAULT 'personal_cabinet',
  "ip" TEXT,
  CONSTRAINT "StaffAcknowledgement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StaffAcknowledgement_userId_type_version_key"
  ON "StaffAcknowledgement"("userId", "type", "version");
CREATE INDEX "StaffAcknowledgement_userId_acceptedAt_idx"
  ON "StaffAcknowledgement"("userId", "acceptedAt");

ALTER TABLE "StaffAcknowledgement"
  ADD CONSTRAINT "StaffAcknowledgement_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
