ALTER TABLE "DocumentVersion" ADD COLUMN "storagePath" TEXT;
CREATE INDEX "DocumentVersion_storagePath_idx" ON "DocumentVersion"("storagePath");
