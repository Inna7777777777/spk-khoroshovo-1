CREATE TABLE "PublicLandingSection" ("id" TEXT NOT NULL,"section" TEXT NOT NULL,"content" JSONB NOT NULL,"updatedAt" TIMESTAMP(3) NOT NULL,"updatedById" TEXT,CONSTRAINT "PublicLandingSection_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "PublicLandingSection_section_key" ON "PublicLandingSection"("section");
CREATE INDEX "PublicLandingSection_updatedAt_idx" ON "PublicLandingSection"("updatedAt");
