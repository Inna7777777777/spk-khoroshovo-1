CREATE TABLE "RevokedSession" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "revokedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RevokedSession_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RevokedSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "RevokedSession_userId_revokedAt_idx" ON "RevokedSession"("userId", "revokedAt");
