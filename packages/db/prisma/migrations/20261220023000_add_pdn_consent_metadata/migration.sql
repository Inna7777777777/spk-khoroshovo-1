ALTER TABLE "RegistrationRequest"
  ADD COLUMN "consentAcceptedAt" TIMESTAMP(3),
  ADD COLUMN "consentPolicyVersion" TEXT,
  ADD COLUMN "consentSource" TEXT;
ALTER TABLE "User"
  ADD COLUMN "consentAcceptedAt" TIMESTAMP(3),
  ADD COLUMN "consentPolicyVersion" TEXT,
  ADD COLUMN "consentSource" TEXT;
