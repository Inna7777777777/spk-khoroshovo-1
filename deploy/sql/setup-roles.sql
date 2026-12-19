-- PostgreSQL 16 role setup for the SPK shared database.
-- Run with a database administrator that can create roles and owns (or can alter)
-- the public schema and existing application objects.
-- Example:
--   psql "$ADMIN_DATABASE_URL" -X -v ON_ERROR_STOP=1 -v db_name=spk_khoroshovo -f deploy/sql/setup-roles.sql
--
-- Run this script a second time AFTER the first successful Prisma migration.
-- That second pass revokes runtime access from public._prisma_migrations, which
-- may have been created by Prisma after the initial role setup.

\set ON_ERROR_STOP on
\prompt -s 'Password for spk_migrator: ' migrator_pass
\prompt -s 'Password for spk_runtime: ' runtime_pass

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'spk_migrator') THEN
    CREATE ROLE spk_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'spk_runtime') THEN
    CREATE ROLE spk_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END
$$;

ALTER ROLE spk_migrator WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'migrator_pass';
ALTER ROLE spk_runtime  WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'runtime_pass';

-- Membership lets a managed-service database administrator transfer ownership
-- without being a PostgreSQL superuser. Runtime must not inherit this role.
GRANT spk_migrator TO CURRENT_USER;
REVOKE spk_migrator FROM spk_runtime;

GRANT CONNECT, TEMPORARY ON DATABASE :"db_name" TO spk_migrator;
GRANT CONNECT ON DATABASE :"db_name" TO spk_runtime;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO spk_migrator;
GRANT USAGE, CREATE ON SCHEMA public TO spk_migrator;
GRANT USAGE ON SCHEMA public TO spk_runtime;

-- Transfer existing tables (including _prisma_migrations), sequences, enums,
-- and user-defined functions/procedures. Extension-owned routines are excluded.
DO $$
DECLARE obj record;
BEGIN
  FOR obj IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO spk_migrator', obj.relname);
  END LOOP;

  FOR obj IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'S'
  LOOP
    EXECUTE format('ALTER SEQUENCE public.%I OWNER TO spk_migrator', obj.relname);
  END LOOP;

  FOR obj IN
    SELECT t.typname
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typtype = 'e'
  LOOP
    EXECUTE format('ALTER TYPE public.%I OWNER TO spk_migrator', obj.typname);
  END LOOP;

  FOR obj IN
    SELECT p.proname, p.prokind, pg_get_function_identity_arguments(p.oid) AS identity_args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind IN ('f', 'p')
      AND NOT EXISTS (
        SELECT 1
        FROM pg_depend d
        WHERE d.classid = 'pg_proc'::regclass
          AND d.objid = p.oid
          AND d.deptype = 'e'
      )
  LOOP
    IF obj.prokind = 'p' THEN
      EXECUTE format('ALTER PROCEDURE public.%I(%s) OWNER TO spk_migrator', obj.proname, obj.identity_args);
    ELSE
      EXECUTE format('ALTER FUNCTION public.%I(%s) OWNER TO spk_migrator', obj.proname, obj.identity_args);
    END IF;
  END LOOP;
END
$$;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO spk_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO spk_runtime;

-- Grant USAGE on all existing public enum types (Prisma schema enums).
DO $$
DECLARE obj record;
BEGIN
  FOR obj IN
    SELECT t.typname
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typtype = 'e'
  LOOP
    EXECUTE format('GRANT USAGE ON TYPE public.%I TO spk_runtime', obj.typname);
  END LOOP;
END
$$;

-- audit_logs is created by Prisma migrations, so it may not exist on the
-- first pass against an empty database. Keep every audit ACL operation behind
-- the existence check; dynamic SQL avoids resolving the relation too early.
DO $$
DECLARE obj record;
BEGIN
  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE public.audit_logs FROM PUBLIC, spk_runtime';
    EXECUTE 'GRANT SELECT, INSERT ON TABLE public.audit_logs TO spk_runtime';

    -- Column-level ACLs are independent of table-level ACLs.
    FOR obj IN
      SELECT a.attname
      FROM pg_attribute a
      WHERE a.attrelid = to_regclass('public.audit_logs')
        AND a.attnum > 0
        AND NOT a.attisdropped
    LOOP
      EXECUTE format(
        'REVOKE ALL PRIVILEGES (%I) ON TABLE public.audit_logs FROM PUBLIC, spk_runtime',
        obj.attname
      );
    END LOOP;
  END IF;
END
$$;

-- Future objects created by spk_migrator inherit these runtime privileges.
-- PostgreSQL has no per-table exception in ALTER DEFAULT PRIVILEGES. Therefore,
-- after Prisma first creates _prisma_migrations, rerun this script to revoke
-- runtime access from that internal table (it is stable after creation).
ALTER DEFAULT PRIVILEGES FOR ROLE spk_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO spk_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE spk_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO spk_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE spk_migrator IN SCHEMA public
  GRANT USAGE ON TYPES TO spk_runtime;

DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    REVOKE ALL PRIVILEGES ON TABLE public._prisma_migrations FROM PUBLIC, spk_runtime;
  END IF;
END
$$;

\unset migrator_pass
\unset runtime_pass
\echo 'Role setup completed. Run check-roles.sql; after the first Prisma migration, rerun this script and check again.'
