-- Durable, voluntary MAX account linking. Audit-log tables and guards are untouched.
CREATE TABLE "MaxBindingChallenge" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "payload" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MaxBindingChallenge_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MaxBindingChallenge_payload_key" ON "MaxBindingChallenge"("payload");
CREATE INDEX "MaxBindingChallenge_userId_createdAt_idx" ON "MaxBindingChallenge"("userId", "createdAt");
CREATE INDEX "MaxBindingChallenge_expiresAt_consumedAt_idx" ON "MaxBindingChallenge"("expiresAt", "consumedAt");
ALTER TABLE "MaxBindingChallenge"
  ADD CONSTRAINT "MaxBindingChallenge_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "MaxConversationLink" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "chatId" TEXT NOT NULL,
  "maxUserId" TEXT NOT NULL,
  "consentedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "initiatedByUser" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "MaxConversationLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MaxConversationLink_userId_key" ON "MaxConversationLink"("userId");
CREATE UNIQUE INDEX "MaxConversationLink_chatId_maxUserId_key" ON "MaxConversationLink"("chatId", "maxUserId");
CREATE INDEX "MaxConversationLink_revokedAt_idx" ON "MaxConversationLink"("revokedAt");
ALTER TABLE "MaxConversationLink"
  ADD CONSTRAINT "MaxConversationLink_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
