CREATE TABLE "OfficialPersonalDataConsent" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "purposes" TEXT[] NOT NULL,
  "subjectName" TEXT NOT NULL,
  "operatorSnapshot" JSONB NOT NULL,
  "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "withdrawnAt" TIMESTAMP(3),
  "source" TEXT NOT NULL DEFAULT 'personal_cabinet',
  "ip" TEXT,
  CONSTRAINT "OfficialPersonalDataConsent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OfficialPersonalDataConsent_userId_acceptedAt_idx" ON "OfficialPersonalDataConsent"("userId", "acceptedAt");
CREATE INDEX "OfficialPersonalDataConsent_userId_version_withdrawnAt_idx" ON "OfficialPersonalDataConsent"("userId", "version", "withdrawnAt");
ALTER TABLE "OfficialPersonalDataConsent" ADD CONSTRAINT "OfficialPersonalDataConsent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
