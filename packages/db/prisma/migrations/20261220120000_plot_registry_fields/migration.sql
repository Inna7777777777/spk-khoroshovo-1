ALTER TYPE "PlotStatus" ADD VALUE IF NOT EXISTS 'OCCUPIED_MEMBER';
ALTER TYPE "PlotStatus" ADD VALUE IF NOT EXISTS 'OCCUPIED_NON_MEMBER';
ALTER TYPE "PlotStatus" ADD VALUE IF NOT EXISTS 'UNASSIGNED';
ALTER TYPE "PlotStatus" ADD VALUE IF NOT EXISTS 'COMMON_LAND';

ALTER TABLE "Plot"
  ADD COLUMN "lineName" TEXT,
  ADD COLUMN "areaSqm" DECIMAL(12,2),
  ADD COLUMN "ownerUserId" TEXT,
  ADD COLUMN "membershipDate" TIMESTAMP(3),
  ADD COLUMN "exclusionDate" TIMESTAMP(3),
  ADD COLUMN "contributionFactor" DECIMAL(8,4) NOT NULL DEFAULT 1.0000,
  ADD COLUMN "powerAccount" TEXT,
  ADD COLUMN "directPowerContract" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "boardNote" TEXT;

ALTER TABLE "Plot"
  ADD CONSTRAINT "Plot_ownerUserId_fkey"
  FOREIGN KEY ("ownerUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "Plot_lineName_plotNumber_idx" ON "Plot"("lineName", "plotNumber");
CREATE INDEX "Plot_status_lineName_idx" ON "Plot"("status", "lineName");
CREATE INDEX "Plot_ownerUserId_idx" ON "Plot"("ownerUserId");
