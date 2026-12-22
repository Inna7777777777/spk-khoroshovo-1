-- Additive only: durable one-time challenges and voluntary messenger links.
CREATE TABLE "MessengerBindingChallenge" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "payload" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MessengerBindingChallenge_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MessengerBindingChallenge_payload_key" ON "MessengerBindingChallenge"("payload");
CREATE INDEX "MessengerBindingChallenge_userId_channel_createdAt_idx" ON "MessengerBindingChallenge"("userId", "channel", "createdAt");
CREATE INDEX "MessengerBindingChallenge_expiresAt_consumedAt_idx" ON "MessengerBindingChallenge"("expiresAt", "consumedAt");
ALTER TABLE "MessengerBindingChallenge" ADD CONSTRAINT "MessengerBindingChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "MessengerConversationLink" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "recipientExternalId" TEXT NOT NULL,
  "consentedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "initiatedByUser" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "MessengerConversationLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MessengerConversationLink_userId_channel_key" ON "MessengerConversationLink"("userId", "channel");
CREATE UNIQUE INDEX "MessengerConversationLink_channel_recipientExternalId_key" ON "MessengerConversationLink"("channel", "recipientExternalId");
CREATE INDEX "MessengerConversationLink_revokedAt_idx" ON "MessengerConversationLink"("revokedAt");
ALTER TABLE "MessengerConversationLink" ADD CONSTRAINT "MessengerConversationLink_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
