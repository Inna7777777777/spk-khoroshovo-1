-- Initial PostgreSQL schema generated from packages/db/prisma/schema.prisma.
-- LandRightKind.UNKNOWN is intentionally introduced by the immediately following migration.

CREATE TYPE "RoleCode" AS ENUM ('ADMIN', 'CHAIRMAN', 'BOARD', 'ACCOUNTANT', 'AUDITOR', 'GARDENER_MEMBER', 'USER_NON_MEMBER');
CREATE TYPE "LandRightKind" AS ENUM ('OWNERSHIP', 'LEASE', 'USER_WITHOUT_RIGHT');
CREATE TYPE "PlotStatus" AS ENUM ('UNVERIFIED', 'AVAILABLE', 'ASSIGNED', 'RESERVED', 'DISPUTED', 'INACTIVE');
CREATE TYPE "MemberRecordStatus" AS ENUM ('APPLICANT', 'ACTIVE', 'EXITED', 'EXCLUDED');
CREATE TYPE "ChargeCategory" AS ENUM ('ENTRANCE_FEE', 'RESERVE_FUND', 'MEMBERSHIP_FEE', 'ADDITIONAL_FEE', 'ELECTRICITY', 'INFRASTRUCTURE_USE');
CREATE TYPE "ExemptionBasis" AS ENUM ('HEIR_ENTRANCE_5_18', 'CAVALIER_SLAVA_ENTRANCE_5_18', 'HERO_ENTRANCE_5_18', 'HERO_MEMBERSHIP_5_19', 'FOUNDER_CHARTER_5_10', 'BOARD_CHARTER_5_10');
CREATE TYPE "PaymentMethod" AS ENUM ('CARD', 'SBP', 'SBER_PAY', 'T_PAY', 'MIR_PAY', 'GOST_QR_RECEIPT', 'BANK_TRANSFER_MANUAL');
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'AWAITING_MANUAL_REVIEW', 'SUCCEEDED', 'FAILED', 'REFUNDED');
CREATE TYPE "AllocationTarget" AS ENUM ('PRINCIPAL', 'PENALTY');
CREATE TYPE "ExportAdapterKind" AS ENUM ('ONE_C_CLIENT_BANK', 'ONE_C_COMMERCEML', 'KONTUR_USN', 'KONTUR_NKO_BALANCE', 'KONTUR_RSV', 'KONTUR_6NDFL', 'KONTUR_EFS1', 'DIADOC_EDO', 'LEDGER_XLSX');
CREATE TYPE "BatchWorkflowStatus" AS ENUM ('DRAFT', 'SCHEMA_VALIDATED', 'VALIDATION_FAILED', 'AWAITING_SIGN', 'EXPORTED', 'ACCEPTED', 'REJECTED');
CREATE TYPE "MeetingForm" AS ENUM ('IN_PERSON', 'HYBRID', 'ABSENTEE');
CREATE TYPE "VoteChoice" AS ENUM ('FOR', 'AGAINST', 'ABSTAIN');
CREATE TYPE "DocCategory" AS ENUM ('CHARTER', 'PROTOCOL', 'BUDGET_ESTIMATE', 'CONTRACT', 'ACT', 'REVISION_ACT', 'LAW_RF', 'TAX_REPORT');

CREATE TABLE "User" (
  "id" TEXT NOT NULL,
  "email" TEXT,
  "phone" TEXT NOT NULL,
  "fullName" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "totpSecret" TEXT,
  "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
  "activeRole" "RoleCode" NOT NULL DEFAULT 'GARDENER_MEMBER',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

CREATE TABLE "Plot" (
  "id" TEXT NOT NULL,
  "plotNumber" TEXT NOT NULL,
  "street" TEXT,
  "cadastralNumber" TEXT,
  "parentMassifCad" TEXT NOT NULL DEFAULT '50:34:0010510:677',
  "areaSotka" DECIMAL(8,2) NOT NULL DEFAULT 12.00,
  "boundaryGeoJson" JSONB,
  "developmentDueAt" TIMESTAMP(3),
  "status" "PlotStatus" NOT NULL DEFAULT 'UNVERIFIED',
  CONSTRAINT "Plot_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Plot_plotNumber_key" ON "Plot"("plotNumber");
CREATE UNIQUE INDEX "Plot_cadastralNumber_key" ON "Plot"("cadastralNumber");

CREATE TABLE "PlotStatusHistory" (
  "id" TEXT NOT NULL,
  "plotId" TEXT NOT NULL,
  "fromStatus" "PlotStatus",
  "toStatus" "PlotStatus" NOT NULL,
  "reason" TEXT NOT NULL,
  "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "changedById" TEXT,
  CONSTRAINT "PlotStatusHistory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PlotStatusHistory_plotId_changedAt_idx" ON "PlotStatusHistory"("plotId", "changedAt");

CREATE TABLE "CooperativeMembership" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "status" "MemberRecordStatus" NOT NULL,
  "isFounder" BOOLEAN NOT NULL DEFAULT false,
  "entryObligationsCleared" BOOLEAN NOT NULL DEFAULT true,
  "joinedAt" TIMESTAMP(3) NOT NULL,
  "endedAt" TIMESTAMP(3),
  "protocolRef" TEXT,
  "memberBookNo" TEXT,
  "memberBookDueAt" TIMESTAMP(3),
  CONSTRAINT "CooperativeMembership_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UserRole" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" "RoleCode" NOT NULL,
  "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserRole_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "UserRole_userId_role_key" ON "UserRole"("userId", "role");

CREATE TABLE "PlotTenure" (
  "id" TEXT NOT NULL,
  "plotId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "rightKind" "LandRightKind" NOT NULL,
  "docRef" TEXT,
  "validFrom" TIMESTAMP(3) NOT NULL,
  "validTo" TIMESTAMP(3),
  CONSTRAINT "PlotTenure_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PlotTenure_plotId_validFrom_validTo_idx" ON "PlotTenure"("plotId", "validFrom", "validTo");

CREATE TABLE "BoardTerm" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "isChairman" BOOLEAN NOT NULL DEFAULT false,
  "electedAt" TIMESTAMP(3) NOT NULL,
  "termEndsAt" TIMESTAMP(3) NOT NULL,
  "endedAt" TIMESTAMP(3),
  CONSTRAINT "BoardTerm_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExemptionRule" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "basis" "ExemptionBasis" NOT NULL,
  "categories" "ChargeCategory"[] NOT NULL,
  "validFrom" TIMESTAMP(3) NOT NULL,
  "validTo" TIMESTAMP(3),
  "proofDoc" TEXT,
  CONSTRAINT "ExemptionRule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TariffVersion" (
  "id" TEXT NOT NULL,
  "category" "ChargeCategory" NOT NULL,
  "effectiveFrom" TIMESTAMP(3) NOT NULL,
  "effectiveTo" TIMESTAMP(3),
  "protocolRef" TEXT NOT NULL,
  "amountRub" DECIMAL(12,2) NOT NULL,
  "baseSotka" DECIMAL(8,2) NOT NULL DEFAULT 12.00,
  "dueDayNextMonth" INTEGER,
  "graceMonths" INTEGER NOT NULL DEFAULT 0,
  "dailyPenaltyRate" DECIMAL(6,4) NOT NULL DEFAULT 0,
  "maxPenaltyDays" INTEGER,
  "maxPenaltyRatio" DECIMAL(5,2),
  CONSTRAINT "TariffVersion_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TariffVersion_category_effectiveFrom_idx" ON "TariffVersion"("category", "effectiveFrom");

CREATE TABLE "Meter" (
  "id" TEXT NOT NULL,
  "plotId" TEXT NOT NULL,
  "type" TEXT NOT NULL DEFAULT 'ELECTRICITY',
  "serialNo" TEXT NOT NULL,
  CONSTRAINT "Meter_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "MeterReading" (
  "id" TEXT NOT NULL,
  "meterId" TEXT NOT NULL,
  "periodYm" TEXT NOT NULL,
  "value" DECIMAL(12,3) NOT NULL,
  "photoS3Key" TEXT,
  "verified" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MeterReading_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MeterReading_meterId_periodYm_key" ON "MeterReading"("meterId", "periodYm");

CREATE TABLE "Charge" (
  "id" TEXT NOT NULL,
  "plotId" TEXT NOT NULL,
  "tariffVersionId" TEXT NOT NULL,
  "category" "ChargeCategory" NOT NULL,
  "basisRef" TEXT NOT NULL,
  "periodYm" TEXT NOT NULL,
  "principalRub" DECIMAL(12,2) NOT NULL,
  "dueDate" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Charge_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Charge_plotId_periodYm_category_idx" ON "Charge"("plotId", "periodYm", "category");

CREATE TABLE "PenaltyCalculationLog" (
  "id" TEXT NOT NULL,
  "chargeId" TEXT NOT NULL,
  "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "overdueDays" INTEGER NOT NULL,
  "baseRub" DECIMAL(12,2) NOT NULL,
  "dailyRate" DECIMAL(6,4) NOT NULL,
  "accruedRub" DECIMAL(12,2) NOT NULL,
  "formulaNote" TEXT NOT NULL,
  CONSTRAINT "PenaltyCalculationLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Payment" (
  "id" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "method" "PaymentMethod" NOT NULL,
  "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
  "amountRub" DECIMAL(12,2) NOT NULL,
  "externalId" TEXT,
  "proofS3Key" TEXT,
  "fiscalReceiptId" TEXT,
  "fiscalUrl" TEXT,
  "confirmedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Payment_idempotencyKey_key" ON "Payment"("idempotencyKey");

CREATE TABLE "PaymentAllocation" (
  "id" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "chargeId" TEXT NOT NULL,
  "target" "AllocationTarget" NOT NULL,
  "amountRub" DECIMAL(12,2) NOT NULL,
  "allocatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PaymentAllocation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LedgerEntry" (
  "id" TEXT NOT NULL,
  "entryDate" TIMESTAMP(3) NOT NULL,
  "documentRef" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "paymentId" TEXT,
  "reversesEntryId" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LedgerEntry_reversesEntryId_key" ON "LedgerEntry"("reversesEntryId");

CREATE TABLE "LedgerLine" (
  "id" TEXT NOT NULL,
  "entryId" TEXT NOT NULL,
  "accountCode" TEXT NOT NULL,
  "debitRub" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  "creditRub" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  "plotId" TEXT,
  CONSTRAINT "LedgerLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "IntegrationBatch" (
  "id" TEXT NOT NULL,
  "adapter" "ExportAdapterKind" NOT NULL,
  "status" "BatchWorkflowStatus" NOT NULL DEFAULT 'DRAFT',
  "periodFrom" TIMESTAMP(3) NOT NULL,
  "periodTo" TIMESTAMP(3) NOT NULL,
  "payloadS3Key" TEXT,
  "sha256Hex" TEXT,
  "validationLog" JSONB,
  "externalRef" TEXT,
  "signedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IntegrationBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Meeting" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "form" "MeetingForm" NOT NULL,
  "isExtraordinary" BOOLEAN NOT NULL DEFAULT false,
  "noticeSentAt" TIMESTAMP(3) NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "protocolDueAt" TIMESTAMP(3) NOT NULL,
  "protocolS3Key" TEXT,
  "livekitRoom" TEXT,
  CONSTRAINT "Meeting_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "MeetingEligibilitySnapshot" (
  "id" TEXT NOT NULL,
  "meetingId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "canVote" BOOLEAN NOT NULL,
  "isBoardMember" BOOLEAN NOT NULL,
  "reasonCode" TEXT NOT NULL,
  "frozenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MeetingEligibilitySnapshot_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MeetingEligibilitySnapshot_meetingId_userId_key" ON "MeetingEligibilitySnapshot"("meetingId", "userId");

CREATE TABLE "AgendaItem" (
  "id" TEXT NOT NULL,
  "meetingId" TEXT NOT NULL,
  "orderNo" INTEGER NOT NULL,
  "question" TEXT NOT NULL,
  CONSTRAINT "AgendaItem_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Ballot" (
  "id" TEXT NOT NULL,
  "agendaItemId" TEXT NOT NULL,
  "voterId" TEXT NOT NULL,
  "choice" "VoteChoice" NOT NULL,
  "castAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Ballot_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Ballot_agendaItemId_voterId_key" ON "Ballot"("agendaItemId", "voterId");

CREATE TABLE "Document" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "category" "DocCategory" NOT NULL,
  "visibleRoles" "RoleCode"[] NOT NULL,
  "searchText" TEXT NOT NULL,
  CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "DocumentVersion" (
  "id" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "versionNo" INTEGER NOT NULL,
  "s3Key" TEXT NOT NULL,
  "uploadedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DocumentVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DocumentVersion_documentId_versionNo_key" ON "DocumentVersion"("documentId", "versionNo");

CREATE TABLE "CalendarEvent" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "description" TEXT,
  CONSTRAINT "CalendarEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChatChannel" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "allowedRoles" "RoleCode"[] NOT NULL,
  CONSTRAINT "ChatChannel_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ChatChannel_slug_key" ON "ChatChannel"("slug");
CREATE TABLE "ChatMessage" (
  "id" TEXT NOT NULL,
  "channelId" TEXT NOT NULL,
  "authorId" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "replyToId" TEXT,
  "attachment" TEXT,
  "pinned" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Ticket" (
  "id" TEXT NOT NULL,
  "authorId" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Ticket_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit_logs" (
  "id" TEXT NOT NULL,
  "actorId" TEXT,
  "action" TEXT NOT NULL,
  "entity" TEXT NOT NULL,
  "entityId" TEXT,
  "metaJson" JSONB,
  "ip" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "PlotStatusHistory" ADD CONSTRAINT "PlotStatusHistory_plotId_fkey" FOREIGN KEY ("plotId") REFERENCES "Plot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlotStatusHistory" ADD CONSTRAINT "PlotStatusHistory_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CooperativeMembership" ADD CONSTRAINT "CooperativeMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "UserRole" ADD CONSTRAINT "UserRole_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlotTenure" ADD CONSTRAINT "PlotTenure_plotId_fkey" FOREIGN KEY ("plotId") REFERENCES "Plot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlotTenure" ADD CONSTRAINT "PlotTenure_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BoardTerm" ADD CONSTRAINT "BoardTerm_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ExemptionRule" ADD CONSTRAINT "ExemptionRule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Meter" ADD CONSTRAINT "Meter_plotId_fkey" FOREIGN KEY ("plotId") REFERENCES "Plot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MeterReading" ADD CONSTRAINT "MeterReading_meterId_fkey" FOREIGN KEY ("meterId") REFERENCES "Meter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_plotId_fkey" FOREIGN KEY ("plotId") REFERENCES "Plot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_tariffVersionId_fkey" FOREIGN KEY ("tariffVersionId") REFERENCES "TariffVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PenaltyCalculationLog" ADD CONSTRAINT "PenaltyCalculationLog_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "Charge"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "Charge"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_reversesEntryId_fkey" FOREIGN KEY ("reversesEntryId") REFERENCES "LedgerEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LedgerLine" ADD CONSTRAINT "LedgerLine_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "LedgerEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MeetingEligibilitySnapshot" ADD CONSTRAINT "MeetingEligibilitySnapshot_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MeetingEligibilitySnapshot" ADD CONSTRAINT "MeetingEligibilitySnapshot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AgendaItem" ADD CONSTRAINT "AgendaItem_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Ballot" ADD CONSTRAINT "Ballot_agendaItemId_fkey" FOREIGN KEY ("agendaItemId") REFERENCES "AgendaItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Ballot" ADD CONSTRAINT "Ballot_voterId_fkey" FOREIGN KEY ("voterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "ChatChannel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
