#!/usr/bin/env bash
# PostgreSQL constraint and race-condition checks. Run only against disposable CI databases.
set -Eeuo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
DB_URL="${DATABASE_URL%%\?*}"
psql "$DB_URL" -X -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
SELECT 1;
SQL
UUID() { cat /proc/sys/kernel/random/uuid; }
USER_A="ci-role-$(UUID)"
USER_B="ci-role-$(UUID)"
USER_C="ci-role-$(UUID)"
USER_D="ci-role-$(UUID)"
ID_A="ci-appointment-$(UUID)"
ID_B="ci-appointment-$(UUID)"
ID_C="ci-appointment-$(UUID)"
ID_CI_A="ci-appointment-$(UUID)"
ID_CI_B="ci-appointment-$(UUID)"
for user in "$USER_A" "$USER_B" "$USER_C" "$USER_D"; do
  psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c \
    "INSERT INTO \"User\" (id, phone, \"fullName\", \"passwordHash\") VALUES ('$user', '$user', 'CI Role Test', 'not-a-login-hash')"
done

# Approval without a recorded original/certified-copy check must fail closed.
psql "$DB_URL" -X -v ON_ERROR_STOP=1 <<SQL
DO \$test\$
DECLARE rejected boolean := false;
BEGIN
  BEGIN
    INSERT INTO "RoleAppointment" (id, "userId", role, status, "basisDocument", "protocolDate", "validFrom", "validTo", "reviewedById")
    VALUES ('ci-evidence-$(UUID)', '$USER_D', 'AUDITOR', 'APPROVED', 'CI missing evidence', '2027-01-01', '2027-01-01', '2027-12-31', '$USER_A');
  EXCEPTION WHEN check_violation THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Appointment was approved without manual evidence verification'; END IF;
END
\$test\$;
SQL

# One pending request per user/role.
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c \
  "INSERT INTO \"RoleAppointment\" (id, \"userId\", role, \"basisDocument\", \"protocolDate\", \"validFrom\", \"validTo\") VALUES ('$ID_A', '$USER_A', 'BOARD', 'CI protocol', '2027-01-01', '2027-01-01', '2027-12-31')"
psql "$DB_URL" -X -v ON_ERROR_STOP=1 <<SQL
DO \$test\$
DECLARE rejected boolean := false;
BEGIN
  BEGIN
    INSERT INTO "RoleAppointment" (id, "userId", role, "basisDocument", "protocolDate", "validFrom", "validTo")
    VALUES ('$ID_B', '$USER_A', 'BOARD', 'CI duplicate', '2027-01-01', '2027-01-01', '2027-12-31');
  EXCEPTION WHEN unique_violation THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Duplicate pending appointment was not rejected'; END IF;
END
\$test\$;
SQL

# A second request is also blocked while the first decision awaits personal confirmation.
psql "$DB_URL" -X -v ON_ERROR_STOP=1 <<SQL
DO \$test\$
DECLARE rejected boolean := false;
BEGIN
  BEGIN
    INSERT INTO "RoleAppointment" (id, "userId", role, status, "basisDocument", "protocolDate", "validFrom", "validTo", "evidenceType", "evidenceCheckedAt", "reviewedById")
    VALUES ('ci-awaiting-$(UUID)', '$USER_A', 'BOARD', 'AWAITING_CONFIRMATION', 'CI awaiting acknowledgement', '2027-01-01', '2027-01-01', '2027-12-31', 'ORIGINAL', '2027-01-01', '$USER_B');
  EXCEPTION WHEN unique_violation THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Second open appointment was not rejected'; END IF;
END
\$test\$;
SQL

# Approved chair terms cannot overlap, but sequential terms remain valid.
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c \
  "INSERT INTO \"RoleAppointment\" (id, \"userId\", role, status, \"basisDocument\", \"protocolDate\", \"validFrom\", \"validTo\", \"evidenceType\", \"evidenceCheckedAt\", \"reviewedById\") VALUES ('$ID_B', '$USER_B', 'CHAIRMAN', 'APPROVED', 'CI assembly protocol', '2040-01-01', '2040-01-01', '2040-12-31', 'ORIGINAL', '2040-01-01', '$USER_A')"
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c \
  "INSERT INTO \"RoleAppointment\" (id, \"userId\", role, status, \"basisDocument\", \"protocolDate\", \"validFrom\", \"validTo\", \"evidenceType\", \"evidenceCheckedAt\", \"reviewedById\") VALUES ('$ID_C', '$USER_C', 'CHAIRMAN', 'APPROVED', 'CI next assembly protocol', '2041-01-01', '2041-01-01', '2041-12-31', 'ORIGINAL', '2041-01-01', '$USER_A')"

# Two concurrent approvals for the same unique chair seat: exactly one can commit.
LOG_A="$(mktemp)"
LOG_B="$(mktemp)"
cleanup() { rm -f "$LOG_A" "$LOG_B"; }
trap cleanup EXIT
set +e
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c \
  "INSERT INTO \"RoleAppointment\" (id, \"userId\", role, status, \"basisDocument\", \"protocolDate\", \"validFrom\", \"validTo\", \"evidenceType\", \"evidenceCheckedAt\", \"reviewedById\") VALUES ('$ID_CI_A', '$USER_C', 'CHAIRMAN', 'APPROVED', 'CI concurrent protocol A', '2042-01-01', '2042-01-01', '2042-12-31', 'ORIGINAL', '2042-01-01', '$USER_A')" >"$LOG_A" 2>&1 &
PID_A=$!
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c \
  "INSERT INTO \"RoleAppointment\" (id, \"userId\", role, status, \"basisDocument\", \"protocolDate\", \"validFrom\", \"validTo\", \"evidenceType\", \"evidenceCheckedAt\", \"reviewedById\") VALUES ('$ID_CI_B', '$USER_D', 'CHAIRMAN', 'APPROVED', 'CI concurrent protocol B', '2042-01-01', '2042-01-01', '2042-12-31', 'ORIGINAL', '2042-01-01', '$USER_A')" >"$LOG_B" 2>&1 &
PID_B=$!
wait "$PID_A"; STATUS_A=$?
wait "$PID_B"; STATUS_B=$?
set -e
SUCCESS=0
[[ "$STATUS_A" -eq 0 ]] && SUCCESS=$((SUCCESS+1))
[[ "$STATUS_B" -eq 0 ]] && SUCCESS=$((SUCCESS+1))
[[ "$SUCCESS" -eq 1 ]] || { cat "$LOG_A" "$LOG_B" >&2; echo "Concurrent chairman approval did not serialize" >&2; exit 1; }

# The persistent idempotency key has a database-enforced uniqueness boundary.
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c \
  "INSERT INTO \"IdempotencyRecord\" (id, \"actorId\", scope, key, \"requestHash\", status, \"statusCode\", \"responseBody\", \"completedAt\") VALUES ('ci-idem-$(UUID)', '$USER_A', '/api/ci', 'ci-idempotency-key-123456', repeat('a',64), 'COMPLETED', 200, '{}'::jsonb, now())"
psql "$DB_URL" -X -v ON_ERROR_STOP=1 <<SQL
DO \$test\$
DECLARE rejected boolean := false;
BEGIN
  BEGIN
    INSERT INTO "IdempotencyRecord" (id, "actorId", scope, key, "requestHash")
    VALUES ('ci-idem-duplicate-$(UUID)', '$USER_A', '/api/ci', 'ci-idempotency-key-123456', repeat('a',64));
  EXCEPTION WHEN unique_violation THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Duplicate idempotency key was not rejected'; END IF;
END
\$test\$;
SQL

# The same serialization guarantee applies to the single ADMIN appointment.
ID_ADMIN_A="ci-admin-appointment-$(UUID)"
ID_ADMIN_B="ci-admin-appointment-$(UUID)"
LOG_ADMIN_A="$(mktemp)"
LOG_ADMIN_B="$(mktemp)"
set +e
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c \
  "INSERT INTO \"RoleAppointment\" (id, \"userId\", role, status, \"basisDocument\", \"protocolDate\", \"validFrom\", \"validTo\", \"evidenceType\", \"evidenceCheckedAt\", \"reviewedById\") VALUES ('$ID_ADMIN_A', '$USER_C', 'ADMIN', 'APPROVED', 'CI admin protocol A', '2030-01-01', '2030-01-01', '2030-12-31', 'ORIGINAL', '2030-01-01', '$USER_A')" >"$LOG_ADMIN_A" 2>&1 &
PID_ADMIN_A=$!
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c \
  "INSERT INTO \"RoleAppointment\" (id, \"userId\", role, status, \"basisDocument\", \"protocolDate\", \"validFrom\", \"validTo\", \"evidenceType\", \"evidenceCheckedAt\", \"reviewedById\") VALUES ('$ID_ADMIN_B', '$USER_D', 'ADMIN', 'APPROVED', 'CI admin protocol B', '2030-01-01', '2030-01-01', '2030-12-31', 'ORIGINAL', '2030-01-01', '$USER_A')" >"$LOG_ADMIN_B" 2>&1 &
PID_ADMIN_B=$!
wait "$PID_ADMIN_A"; STATUS_ADMIN_A=$?
wait "$PID_ADMIN_B"; STATUS_ADMIN_B=$?
set -e
ADMIN_SUCCESS=0
[[ "$STATUS_ADMIN_A" -eq 0 ]] && ADMIN_SUCCESS=$((ADMIN_SUCCESS+1))
[[ "$STATUS_ADMIN_B" -eq 0 ]] && ADMIN_SUCCESS=$((ADMIN_SUCCESS+1))
[[ "$ADMIN_SUCCESS" -eq 1 ]] || { cat "$LOG_ADMIN_A" "$LOG_ADMIN_B" >&2; echo "Concurrent ADMIN assignment did not serialize" >&2; exit 1; }
rm -f "$LOG_ADMIN_A" "$LOG_ADMIN_B"

# Verify that competing approval transactions write an audit row only for the
# winner. The same advisory lock order as the API is used before the insert.
RACE_USER_A="ci-chair-race-$(UUID)"
RACE_USER_B="ci-chair-race-$(UUID)"
for user in "$RACE_USER_A" "$RACE_USER_B"; do
  psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c \
    "INSERT INTO \"User\" (id, phone, \"fullName\", \"passwordHash\") VALUES ('$user', '$user', 'CI Chair Race', 'not-a-login-hash')"
done
RACE_APPT_A="ci-chair-race-appt-$(UUID)"
RACE_APPT_B="ci-chair-race-appt-$(UUID)"
RACE_AUDIT_A="ci-chair-race-audit-$(UUID)"
RACE_AUDIT_B="ci-chair-race-audit-$(UUID)"
psql "$DB_URL" -X -v ON_ERROR_STOP=1 <<SQL
INSERT INTO "RoleAppointment" (id,"userId",role,status,"basisDocument","protocolDate","validFrom","validTo")
VALUES ('$RACE_APPT_A','$RACE_USER_A','CHAIRMAN','PENDING','CI pending chairman application A','2032-01-01','2032-01-01','2032-12-31');
INSERT INTO "RoleAppointment" (id,"userId",role,status,"basisDocument","protocolDate","validFrom","validTo")
VALUES ('$RACE_APPT_B','$RACE_USER_B','CHAIRMAN','PENDING','CI pending chairman application B','2032-01-01','2032-01-01','2032-12-31');
SQL
LOG_RACE_A="$(mktemp)"
LOG_RACE_B="$(mktemp)"
set +e
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c "BEGIN; SELECT pg_advisory_xact_lock(817234, hashtext('CHAIRMAN')); UPDATE \"RoleAppointment\" SET status='APPROVED',\"reviewedAt\"=now(),\"reviewedById\"='$USER_A',\"evidenceType\"='ORIGINAL',\"evidenceCheckedAt\"=now() WHERE id='$RACE_APPT_A' AND status='PENDING'; INSERT INTO audit_logs (id, action, entity, \"entityId\") VALUES ('$RACE_AUDIT_A','ROLE_APPOINTMENT_APPROVED','RoleAppointment','$RACE_APPT_A'); COMMIT" >"$LOG_RACE_A" 2>&1 &
PID_RACE_A=$!
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c "BEGIN; SELECT pg_advisory_xact_lock(817234, hashtext('CHAIRMAN')); UPDATE \"RoleAppointment\" SET status='APPROVED',\"reviewedAt\"=now(),\"reviewedById\"='$USER_A',\"evidenceType\"='ORIGINAL',\"evidenceCheckedAt\"=now() WHERE id='$RACE_APPT_B' AND status='PENDING'; INSERT INTO audit_logs (id, action, entity, \"entityId\") VALUES ('$RACE_AUDIT_B','ROLE_APPOINTMENT_APPROVED','RoleAppointment','$RACE_APPT_B'); COMMIT" >"$LOG_RACE_B" 2>&1 &
PID_RACE_B=$!
wait "$PID_RACE_A"; RACE_STATUS_A=$?
wait "$PID_RACE_B"; RACE_STATUS_B=$?
set -e
RACE_SUCCESS=0
[[ "$RACE_STATUS_A" -eq 0 ]] && RACE_SUCCESS=$((RACE_SUCCESS+1))
[[ "$RACE_STATUS_B" -eq 0 ]] && RACE_SUCCESS=$((RACE_SUCCESS+1))
[[ "$RACE_SUCCESS" -eq 1 ]] || { cat "$LOG_RACE_A" "$LOG_RACE_B" >&2; echo "Concurrent approval/audit race failed" >&2; exit 1; }
RACE_ROWS="$(psql "$DB_URL" -X -At -v ON_ERROR_STOP=1 -c "SELECT (SELECT count(*) FROM \"RoleAppointment\" WHERE id IN ('$RACE_APPT_A','$RACE_APPT_B') AND status='APPROVED') || '|' || (SELECT count(*) FROM audit_logs WHERE \"entityId\" IN ('$RACE_APPT_A','$RACE_APPT_B'))")"
[[ "$RACE_ROWS" == "1|1" ]] || { echo "Concurrent approval created duplicate rows/audit: $RACE_ROWS" >&2; exit 1; }
rm -f "$LOG_RACE_A" "$LOG_RACE_B"
echo "CONCURRENT_CHAIRMAN_APPROVAL_AUDIT_OK appointments=1 audit_rows=1"

# Concurrent ADMIN transfers: each transaction revokes the currently approved
# overlapping term before activating its successor, under the shared ADMIN lock.
ADMIN_OLD="ci-admin-old-$(UUID)"
ADMIN_NEW_A="ci-admin-new-a-$(UUID)"
ADMIN_NEW_B="ci-admin-new-b-$(UUID)"
psql "$DB_URL" -X -v ON_ERROR_STOP=1 <<SQL
INSERT INTO "RoleAppointment" (id,"userId",role,status,"basisDocument","protocolDate","validFrom","validTo","evidenceType","evidenceCheckedAt","reviewedById")
VALUES ('$ADMIN_OLD','$USER_B','ADMIN','APPROVED','CI prior assembly decision','2033-01-01','2033-01-01','2033-12-31','ORIGINAL',now(),'$USER_A');
INSERT INTO "RoleAppointment" (id,"userId",role,status,"basisDocument","protocolDate","validFrom","validTo")
VALUES ('$ADMIN_NEW_A','$USER_C','ADMIN','PENDING','CI successor assembly decision A','2033-01-01','2033-01-01','2033-12-31');
INSERT INTO "RoleAppointment" (id,"userId",role,status,"basisDocument","protocolDate","validFrom","validTo")
VALUES ('$ADMIN_NEW_B','$USER_D','ADMIN','PENDING','CI successor assembly decision B','2033-01-01','2033-01-01','2033-12-31');
SQL
LOG_ADMIN_TRANSFER_A="$(mktemp)"
LOG_ADMIN_TRANSFER_B="$(mktemp)"
set +e
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c "BEGIN; SELECT pg_advisory_xact_lock(817234, hashtext('ADMIN')); WITH previous AS (UPDATE \"RoleAppointment\" SET status='REVOKED',\"reviewedAt\"=now(),\"reviewedById\"='$USER_A',\"reviewNote\"='CI concurrent transfer' WHERE role='ADMIN' AND status='APPROVED' AND \"validFrom\" <= '2033-12-31' AND \"validTo\" >= '2033-01-01' RETURNING id) INSERT INTO audit_logs (id, action, entity, \"entityId\") SELECT 'ci-admin-revoke-'||id||'-'||txid_current(),'ADMIN_ROLE_APPOINTMENT_REVOKED','RoleAppointment',id FROM previous; UPDATE \"RoleAppointment\" SET status='APPROVED',\"reviewedAt\"=now(),\"reviewedById\"='$USER_A',\"evidenceType\"='ORIGINAL',\"evidenceCheckedAt\"=now() WHERE id='$ADMIN_NEW_A' AND status='PENDING'; INSERT INTO audit_logs (id, action, entity, \"entityId\") VALUES ('ci-admin-approve-a-$(UUID)','ROLE_APPOINTMENT_APPROVED','RoleAppointment','$ADMIN_NEW_A'); COMMIT" >"$LOG_ADMIN_TRANSFER_A" 2>&1 &
PID_ADMIN_TRANSFER_A=$!
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c "BEGIN; SELECT pg_advisory_xact_lock(817234, hashtext('ADMIN')); WITH previous AS (UPDATE \"RoleAppointment\" SET status='REVOKED',\"reviewedAt\"=now(),\"reviewedById\"='$USER_A',\"reviewNote\"='CI concurrent transfer' WHERE role='ADMIN' AND status='APPROVED' AND \"validFrom\" <= '2033-12-31' AND \"validTo\" >= '2033-01-01' RETURNING id) INSERT INTO audit_logs (id, action, entity, \"entityId\") SELECT 'ci-admin-revoke-'||id||'-'||txid_current(),'ADMIN_ROLE_APPOINTMENT_REVOKED','RoleAppointment',id FROM previous; UPDATE \"RoleAppointment\" SET status='APPROVED',\"reviewedAt\"=now(),\"reviewedById\"='$USER_A',\"evidenceType\"='ORIGINAL',\"evidenceCheckedAt\"=now() WHERE id='$ADMIN_NEW_B' AND status='PENDING'; INSERT INTO audit_logs (id, action, entity, \"entityId\") VALUES ('ci-admin-approve-b-$(UUID)','ROLE_APPOINTMENT_APPROVED','RoleAppointment','$ADMIN_NEW_B'); COMMIT" >"$LOG_ADMIN_TRANSFER_B" 2>&1 &
PID_ADMIN_TRANSFER_B=$!
wait "$PID_ADMIN_TRANSFER_A"; ADMIN_TRANSFER_STATUS_A=$?
wait "$PID_ADMIN_TRANSFER_B"; ADMIN_TRANSFER_STATUS_B=$?
set -e
[[ "$ADMIN_TRANSFER_STATUS_A" -eq 0 && "$ADMIN_TRANSFER_STATUS_B" -eq 0 ]] || { cat "$LOG_ADMIN_TRANSFER_A" "$LOG_ADMIN_TRANSFER_B" >&2; echo "Concurrent ADMIN transfer transaction failed" >&2; exit 1; }
rm -f "$LOG_ADMIN_TRANSFER_A" "$LOG_ADMIN_TRANSFER_B"
ADMIN_TRANSFER="$(psql "$DB_URL" -X -At -v ON_ERROR_STOP=1 -c "SELECT (SELECT count(*) FROM \"RoleAppointment\" WHERE id IN ('$ADMIN_OLD','$ADMIN_NEW_A','$ADMIN_NEW_B') AND status='APPROVED') || '|' || (SELECT count(*) FROM \"RoleAppointment\" WHERE id IN ('$ADMIN_OLD','$ADMIN_NEW_A','$ADMIN_NEW_B') AND status='REVOKED') || '|' || (SELECT count(*) FROM audit_logs WHERE \"entityId\" IN ('$ADMIN_OLD','$ADMIN_NEW_A','$ADMIN_NEW_B'))")"
[[ "$ADMIN_TRANSFER" == "1|2|4" ]] || { echo "Concurrent ADMIN transfer invariant failed: $ADMIN_TRANSFER" >&2; exit 1; }
echo "ADMIN_TRANSFER_CONCURRENCY_OK approved=1 revoked=2 audit_rows=4"

# Idempotency replay simulation: the same actor/scope/key is claimed once;
# only the winning claim may create the domain row and audit row.
IDEM_USER="ci-idempotency-$(UUID)"
IDEM_KEY="ci-replay-key-$(UUID)"
IDEM_APPT="ci-idem-appointment-$(UUID)"
IDEM_AUDIT="ci-idem-audit-$(UUID)"
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c \
  "INSERT INTO \"User\" (id, phone, \"fullName\", \"passwordHash\") VALUES ('$IDEM_USER','$IDEM_USER','CI Idempotency','not-a-login-hash')"
for ((replay=0; replay<2; replay++)); do
  psql "$DB_URL" -X -v ON_ERROR_STOP=1 <<SQL
DO \$idem\$
DECLARE claimed text;
BEGIN
  INSERT INTO "IdempotencyRecord" (id,"actorId",scope,key,"requestHash",status,"statusCode","responseBody","completedAt")
  VALUES ('ci-idem-$(UUID)','$IDEM_USER','/api/admin/role-appointments/decision','$IDEM_KEY',repeat('b',64),'COMPLETED',200,'{"status":"APPROVED"}'::jsonb,now())
  ON CONFLICT ("actorId",scope,key) DO NOTHING
  RETURNING id INTO claimed;
  IF claimed IS NOT NULL THEN
    INSERT INTO "RoleAppointment" (id,"userId",role,status,"basisDocument","protocolDate","validFrom","validTo","evidenceType","evidenceCheckedAt","reviewedById")
    VALUES ('$IDEM_APPT','$IDEM_USER','AUDITOR','APPROVED','CI idempotent replay','2034-01-01','2034-01-01','2034-12-31','ORIGINAL',now(),'$USER_A');
    INSERT INTO audit_logs (id, action, entity, "entityId")
    VALUES ('$IDEM_AUDIT','ROLE_APPOINTMENT_APPROVED','RoleAppointment','$IDEM_APPT');
  END IF;
END
\$idem\$;
SQL
done
IDEM_COUNTS="$(psql "$DB_URL" -X -At -v ON_ERROR_STOP=1 -c "SELECT (SELECT count(*) FROM \"IdempotencyRecord\" WHERE \"actorId\"='$IDEM_USER' AND key='$IDEM_KEY') || '|' || (SELECT count(*) FROM \"RoleAppointment\" WHERE id='$IDEM_APPT') || '|' || (SELECT count(*) FROM audit_logs WHERE id='$IDEM_AUDIT')")"
[[ "$IDEM_COUNTS" == "1|1|1" ]] || { echo "Idempotency replay produced duplicate state: $IDEM_COUNTS" >&2; exit 1; }
echo "IDEMPOTENCY_REPLAY_OK records=1 appointments=1 audit_rows=1"

echo "ROLE_CONCURRENCY_AND_IDEMPOTENCY_CONSTRAINTS_OK"
