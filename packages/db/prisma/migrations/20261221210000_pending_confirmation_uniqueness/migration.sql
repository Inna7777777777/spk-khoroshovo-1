-- Do not allow another request while an approved appointment awaits the candidate's personal confirmations.
CREATE UNIQUE INDEX "RoleAppointment_one_open_request_per_user_role_idx"
  ON "RoleAppointment" ("userId", "role")
  WHERE "status" IN ('PENDING', 'AWAITING_CONFIRMATION');
