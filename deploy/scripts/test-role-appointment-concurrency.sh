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
  "INSERT INTO \"RoleAppointment\" (id, \"userId\", role, status, \"basisDocument\", \"protocolDate\", \"validFrom\", \"validTo\", \"evidenceType\", \"evidenceCheckedAt\", \"reviewedById\") VALUES ('$ID_B', '$USER_B', 'CHAIRMAN', 'APPROVED', 'CI assembly protocol', '2027-01-01', '2027-01-01', '2027-12-31', 'ORIGINAL', '2027-01-01', '$USER_A')"
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c \
  "INSERT INTO \"RoleAppointment\" (id, \"userId\", role, status, \"basisDocument\", \"protocolDate\", \"validFrom\", \"validTo\", \"evidenceType\", \"evidenceCheckedAt\", \"reviewedById\") VALUES ('$ID_C', '$USER_C', 'CHAIRMAN', 'APPROVED', 'CI next assembly protocol', '2028-01-01', '2028-01-01', '2028-12-31', 'ORIGINAL', '2028-01-01', '$USER_A')"

# Two concurrent approvals for the same unique chair seat: exactly one can commit.
LOG_A="$(mktemp)"
LOG_B="$(mktemp)"
cleanup() { rm -f "$LOG_A" "$LOG_B"; }
trap cleanup EXIT
set +e
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c \
  "INSERT INTO \"RoleAppointment\" (id, \"userId\", role, status, \"basisDocument\", \"protocolDate\", \"validFrom\", \"validTo\", \"evidenceType\", \"evidenceCheckedAt\", \"reviewedById\") VALUES ('$ID_CI_A', '$USER_C', 'CHAIRMAN', 'APPROVED', 'CI concurrent protocol A', '2029-01-01', '2029-01-01', '2029-12-31', 'ORIGINAL', '2029-01-01', '$USER_A')" >"$LOG_A" 2>&1 &
PID_A=$!
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c \
  "INSERT INTO \"RoleAppointment\" (id, \"userId\", role, status, \"basisDocument\", \"protocolDate\", \"validFrom\", \"validTo\", \"evidenceType\", \"evidenceCheckedAt\", \"reviewedById\") VALUES ('$ID_CI_B', '$USER_D', 'CHAIRMAN', 'APPROVED', 'CI concurrent protocol B', '2029-01-01', '2029-01-01', '2029-12-31', 'ORIGINAL', '2029-01-01', '$USER_A')" >"$LOG_B" 2>&1 &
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

echo "ROLE_CONCURRENCY_AND_IDEMPOTENCY_CONSTRAINTS_OK"
