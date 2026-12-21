-- An approved appointment remains inactive until the person accepts both current staff documents.
ALTER TYPE "RoleAppointmentStatus" ADD VALUE IF NOT EXISTS 'AWAITING_CONFIRMATION';
