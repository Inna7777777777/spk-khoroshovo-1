ALTER TABLE "Document"
  ADD COLUMN "deletedAt" TIMESTAMP(3),
  ADD COLUMN "deletedById" TEXT;

ALTER TABLE "ChatMessage"
  ADD COLUMN "forumCategory" TEXT NOT NULL DEFAULT 'Общие вопросы';

CREATE TABLE "PublicGuestMessage" (
  "id" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "ipHash" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "moderatedAt" TIMESTAMP(3),
  "moderatedById" TEXT,
  CONSTRAINT "PublicGuestMessage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PublicGuestMessage_status_createdAt_idx"
  ON "PublicGuestMessage"("status", "createdAt");
CREATE INDEX "PublicGuestMessage_ipHash_createdAt_idx"
  ON "PublicGuestMessage"("ipHash", "createdAt");
CREATE INDEX "Document_deletedAt_idx" ON "Document"("deletedAt");
