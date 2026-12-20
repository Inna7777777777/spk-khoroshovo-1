CREATE TYPE "DocumentWorkflowStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'SIGNED', 'ARCHIVED');

CREATE TYPE "DocumentCategory_new" AS ENUM (
  'RECEIPT', 'RECONCILIATION', 'CLAIM', 'MEETING_NOTICE', 'AGENDA', 'BALLOT',
  'PROTOCOL', 'AUDIT_ACT', 'CONTRACT', 'WORK_ACT', 'CHARTER', 'BUDGET', 'LAND', 'APPLICATION'
);

ALTER TABLE "Document"
  ALTER COLUMN "category" TYPE "DocumentCategory_new"
  USING (
    CASE "category"::text
      WHEN 'BUDGET_ESTIMATE' THEN 'BUDGET'
      WHEN 'ACT' THEN 'WORK_ACT'
      WHEN 'REVISION_ACT' THEN 'AUDIT_ACT'
      WHEN 'LAW_RF' THEN 'CHARTER'
      WHEN 'TAX_REPORT' THEN 'BUDGET'
      ELSE "category"::text
    END
  )::"DocumentCategory_new";

DROP TYPE "DocCategory";
ALTER TYPE "DocumentCategory_new" RENAME TO "DocumentCategory";

ALTER TABLE "Document"
  ADD COLUMN "workflowStatus" "DocumentWorkflowStatus" NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "documentYear" INTEGER,
  ADD COLUMN "plotNumber" TEXT,
  ADD COLUMN "ownerUserId" TEXT;

ALTER TABLE "Document"
  ADD CONSTRAINT "Document_ownerUserId_fkey"
  FOREIGN KEY ("ownerUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "Document_category_documentYear_workflowStatus_idx"
  ON "Document"("category", "documentYear", "workflowStatus");
CREATE INDEX "Document_plotNumber_ownerUserId_idx"
  ON "Document"("plotNumber", "ownerUserId");
