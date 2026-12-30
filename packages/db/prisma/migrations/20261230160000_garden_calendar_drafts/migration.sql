-- Additive user-owned garden calendar drafts. This file is not executed by this PR.
CREATE TABLE "GardenCalendarDraft" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "description" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "GardenCalendarDraft_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "GardenCalendarDraft_userId_updatedAt_idx"
ON "GardenCalendarDraft"("userId", "updatedAt");

ALTER TABLE "GardenCalendarDraft"
ADD CONSTRAINT "GardenCalendarDraft_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
