CREATE TABLE "PrivateConversation" (
  "id" TEXT NOT NULL,
  "title" TEXT,
  "isGroup" BOOLEAN NOT NULL DEFAULT false,
  "directKey" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PrivateConversation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PrivateConversation_directKey_key" ON "PrivateConversation"("directKey");
CREATE INDEX "PrivateConversation_updatedAt_idx" ON "PrivateConversation"("updatedAt");
ALTER TABLE "PrivateConversation" ADD CONSTRAINT "PrivateConversation_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PrivateConversationMember" (
  "id" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'MEMBER',
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastReadAt" TIMESTAMP(3),
  "mutedUntil" TIMESTAMP(3),
  CONSTRAINT "PrivateConversationMember_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PrivateConversationMember_conversationId_userId_key" ON "PrivateConversationMember"("conversationId", "userId");
CREATE INDEX "PrivateConversationMember_userId_lastReadAt_idx" ON "PrivateConversationMember"("userId", "lastReadAt");
ALTER TABLE "PrivateConversationMember" ADD CONSTRAINT "PrivateConversationMember_conversationId_fkey"
  FOREIGN KEY ("conversationId") REFERENCES "PrivateConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PrivateConversationMember" ADD CONSTRAINT "PrivateConversationMember_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PrivateMessage" (
  "id" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "senderId" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "replyToId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "editedAt" TIMESTAMP(3),
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "PrivateMessage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PrivateMessage_conversationId_createdAt_idx" ON "PrivateMessage"("conversationId", "createdAt");
CREATE INDEX "PrivateMessage_senderId_createdAt_idx" ON "PrivateMessage"("senderId", "createdAt");
ALTER TABLE "PrivateMessage" ADD CONSTRAINT "PrivateMessage_conversationId_fkey"
  FOREIGN KEY ("conversationId") REFERENCES "PrivateConversation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PrivateMessage" ADD CONSTRAINT "PrivateMessage_senderId_fkey"
  FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PrivateMessage" ADD CONSTRAINT "PrivateMessage_replyToId_fkey"
  FOREIGN KEY ("replyToId") REFERENCES "PrivateMessage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PrivateMessageAttachment" (
  "id" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "uploadedById" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "sha256" TEXT NOT NULL,
  "storagePath" TEXT,
  "content" BYTEA,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PrivateMessageAttachment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PrivateMessageAttachment_messageId_idx" ON "PrivateMessageAttachment"("messageId");
ALTER TABLE "PrivateMessageAttachment" ADD CONSTRAINT "PrivateMessageAttachment_messageId_fkey"
  FOREIGN KEY ("messageId") REFERENCES "PrivateMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PrivateMessageAttachment" ADD CONSTRAINT "PrivateMessageAttachment_uploadedById_fkey"
  FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PrivateMessageReaction" (
  "id" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "emoji" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PrivateMessageReaction_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PrivateMessageReaction_messageId_userId_emoji_key" ON "PrivateMessageReaction"("messageId", "userId", "emoji");
CREATE INDEX "PrivateMessageReaction_messageId_createdAt_idx" ON "PrivateMessageReaction"("messageId", "createdAt");
ALTER TABLE "PrivateMessageReaction" ADD CONSTRAINT "PrivateMessageReaction_messageId_fkey"
  FOREIGN KEY ("messageId") REFERENCES "PrivateMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PrivateMessageReaction" ADD CONSTRAINT "PrivateMessageReaction_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
