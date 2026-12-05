#!/usr/bin/env bash
# Creates its own socket-only cluster; never uses a configured/hosted database.
set -euo pipefail
cd "$(dirname "$0")/../.."
unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGSERVICE PGSERVICEFILE PGOPTIONS
hr_tmp=$(mktemp -d /tmp/hope-hr-access.XXXXXX)
printf 'Local replay logs: %s\n' "$hr_tmp"
mkdir "$hr_tmp/socket"
trap 'pg_ctl -D "$hr_tmp/data" -m immediate stop >/dev/null 2>&1 || true' EXIT
initdb -D "$hr_tmp/data" -A trust --no-locale >"$hr_tmp/init.log"
pg_ctl -D "$hr_tmp/data" -l "$hr_tmp/postgres.log" \
  -o "-k $hr_tmp/socket -p 55266 -h ''" start >/dev/null
hr_psql=(psql -X -h "$hr_tmp/socket" -p 55266 -U "$(id -un)" -d postgres -v ON_ERROR_STOP=1)
# Minimal Supabase Auth objects and deliberately broad default API grants.
# The migration must narrow these; this is not a PostgREST/Auth-server emulator.
"${hr_psql[@]}" >"$hr_tmp/replay.log" <<'SQL'
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
$$;
GRANT USAGE ON SCHEMA auth TO anon,authenticated,service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon,authenticated,service_role;
SQL
for hr_migration in supabase/migrations/*.sql; do
  "${hr_psql[@]}" -1 -f "$hr_migration" >>"$hr_tmp/replay.log" 2>&1
done
"${hr_psql[@]}" -f supabase/seed.sql >>"$hr_tmp/replay.log" 2>&1
"${hr_psql[@]}" -f supabase/verify-seed.sql >>"$hr_tmp/replay.log" 2>&1
"${hr_psql[@]}" -f supabase/tests/s3_hr_access_test.sql >"$hr_tmp/hr-test.log" 2>&1
"${hr_psql[@]}" -f supabase/tests/s3_app_user_employee_link_test.sql >"$hr_tmp/employee-link-test.log" 2>&1
"${hr_psql[@]}" >>"$hr_tmp/hr-test.log" <<'SQL'
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM auth.users WHERE id='eeeeeeee-0266-4000-8000-000000000001')
 OR EXISTS(SELECT 1 FROM auth.users WHERE id::text LIKE 'eeeeeeee-0086-%')
 OR EXISTS(SELECT 1 FROM public.app_user WHERE id::text LIKE 'eeeeeeee-0086-%')
 OR EXISTS(SELECT 1 FROM public.employee WHERE empno='Z0086')
 OR EXISTS(SELECT 1 FROM public.audit_log WHERE record_key='Z0086' OR record_key LIKE 'eeeeeeee-0086-%')
 OR EXISTS(SELECT 1 FROM public.department WHERE deptcode='Z26')
 OR EXISTS(SELECT 1 FROM public.job WHERE jobcode='Z266')
 OR EXISTS(SELECT 1 FROM public.employee WHERE empno='Z0266')
 OR EXISTS(SELECT 1 FROM public.jobhistory WHERE empno='Z0266')
 OR EXISTS(SELECT 1 FROM public.sales WHERE transno='Z266SALE') THEN
   RAISE EXCEPTION 'HR test fixtures survived rollback';
 END IF;
END $$;
SQL
printf 'Clean replay, seed verification, HR/employee-link regressions and fixture rollback: PASS\nLogs: %s\n' "$hr_tmp"
