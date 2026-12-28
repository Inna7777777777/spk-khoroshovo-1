-- Separate membership share obligations from plot-based recurring charges.
-- Meeting attendance is recorded independently from ballots; ballots alone do not prove presence.
CREATE TYPE "MeetingAttendanceMethod" AS ENUM ('IN_PERSON', 'VERIFIED_REMOTE');

CREATE TABLE "ShareContributionObligation" (
  "id" TEXT NOT NULL,
  "membershipId" TEXT NOT NULL,
  "amountRub" DECIMAL(12,2) NOT NULL,
  "dueDate" TIMESTAMP(3) NOT NULL,
  "basisRef" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ShareContributionObligation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MembershipShareAllocation" (
  "id" TEXT NOT NULL,
  "obligationId" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "amountRub" DECIMAL(12,2) NOT NULL,
  "allocatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MembershipShareAllocation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MeetingAttendance" (
  "id" TEXT NOT NULL,
  "meetingId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "method" "MeetingAttendanceMethod" NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "recordedById" TEXT NOT NULL,
  "evidenceRef" TEXT,
  CONSTRAINT "MeetingAttendance_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ShareContributionObligation_membershipId_key" ON "ShareContributionObligation"("membershipId");
CREATE UNIQUE INDEX "MembershipShareAllocation_paymentId_obligationId_key" ON "MembershipShareAllocation"("paymentId", "obligationId");
CREATE INDEX "MembershipShareAllocation_obligationId_allocatedAt_idx" ON "MembershipShareAllocation"("obligationId", "allocatedAt");
CREATE UNIQUE INDEX "MeetingAttendance_meetingId_userId_key" ON "MeetingAttendance"("meetingId", "userId");
CREATE INDEX "MeetingAttendance_meetingId_method_recordedAt_idx" ON "MeetingAttendance"("meetingId", "method", "recordedAt");

ALTER TABLE "ShareContributionObligation" ADD CONSTRAINT "ShareContributionObligation_membershipId_fkey"
  FOREIGN KEY ("membershipId") REFERENCES "CooperativeMembership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MembershipShareAllocation" ADD CONSTRAINT "MembershipShareAllocation_obligationId_fkey"
  FOREIGN KEY ("obligationId") REFERENCES "ShareContributionObligation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MembershipShareAllocation" ADD CONSTRAINT "MembershipShareAllocation_paymentId_fkey"
  FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MeetingAttendance" ADD CONSTRAINT "MeetingAttendance_meetingId_fkey"
  FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MeetingAttendance" ADD CONSTRAINT "MeetingAttendance_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MeetingAttendance" ADD CONSTRAINT "MeetingAttendance_recordedById_fkey"
  FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
