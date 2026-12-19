-- Read-only verification for SPK PostgreSQL roles.
-- Example:
--   psql "$RUNTIME_OR_ADMIN_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f deploy/sql/check-roles.sql

\set ON_ERROR_STOP on

\echo '1. Runtime privileges on public.audit_logs'
SELECT
  has_table_privilege('spk_runtime', 'public.audit_logs', 'SELECT')   AS can_select,
  has_table_privilege('spk_runtime', 'public.audit_logs', 'INSERT')   AS can_insert,
  has_table_privilege('spk_runtime', 'public.audit_logs', 'UPDATE')   AS can_update,
  has_table_privilege('spk_runtime', 'public.audit_logs', 'DELETE')   AS can_delete,
  has_table_privilege('spk_runtime', 'public.audit_logs', 'TRUNCATE') AS can_truncate;

\echo '2. Active user-defined triggers on public.audit_logs'
SELECT
  t.tgname AS trigger_name,
  pg_get_triggerdef(t.oid, true) AS trigger_definition,
  p.proname AS trigger_function,
  CASE t.tgenabled
    WHEN 'O' THEN 'enabled'
    WHEN 'A' THEN 'enabled_always'
    WHEN 'R' THEN 'enabled_replica'
    ELSE 'disabled'
  END AS trigger_state
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE n.nspname = 'public'
  AND c.relname = 'audit_logs'
  AND NOT t.tgisinternal
  AND t.tgenabled <> 'D'
ORDER BY t.tgname;

\echo '3. ENUM types, owners and runtime USAGE privilege'
SELECT
  format('%I.%I', n.nspname, t.typname) AS enum_type,
  pg_get_userbyid(t.typowner) AS owner,
  has_type_privilege('spk_runtime', t.oid, 'USAGE') AS runtime_has_usage
FROM pg_type t
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public'
  AND t.typtype = 'e'
ORDER BY t.typname;

\echo '4. Runtime access to Prisma migration ledger (must be false if table exists)'
SELECT
  to_regclass('public._prisma_migrations') IS NOT NULL AS migration_table_exists,
  CASE WHEN to_regclass('public._prisma_migrations') IS NULL THEN NULL
       ELSE has_table_privilege('spk_runtime', 'public._prisma_migrations', 'SELECT') END AS runtime_can_select_migrations,
  CASE WHEN to_regclass('public._prisma_migrations') IS NULL THEN NULL
       ELSE has_table_privilege('spk_runtime', 'public._prisma_migrations', 'INSERT') END AS runtime_can_insert_migrations;

\echo '5. Roles inherited by spk_runtime (should be empty)'
SELECT parent.rolname AS inherited_role
FROM pg_auth_members m
JOIN pg_roles member ON member.oid = m.member
JOIN pg_roles parent ON parent.oid = m.roleid
WHERE member.rolname = 'spk_runtime'
ORDER BY parent.rolname;
