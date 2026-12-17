ALTER TABLE "DocumentVersion"
  ADD COLUMN "fileName" TEXT,
  ADD COLUMN "mimeType" TEXT,
  ADD COLUMN "sizeBytes" INTEGER,
  ADD COLUMN "sha256" TEXT,
  ADD COLUMN "content" BYTEA;

CREATE INDEX "DocumentVersion_sha256_idx" ON "DocumentVersion"("sha256");
