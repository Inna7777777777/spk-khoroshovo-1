ALTER TABLE "Plot" ADD COLUMN "ownerPhone" TEXT, ADD COLUMN "ownerFullName" TEXT;
CREATE INDEX "Plot_ownerPhone_idx" ON "Plot"("ownerPhone");
