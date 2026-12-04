#!/usr/bin/env bash
# Runs migrations and tests a custom-format dump/restore in an isolated cluster.
set -euo pipefail
repo_root=$(cd "$(dirname "$0")/../.." && pwd)
unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGSERVICE PGSERVICEFILE PGOPTIONS
pg_root=$(mktemp -d /tmp/hope-backup-restore.XXXXXX)
umask 077
cleanup() {
  local exit_code=$?
  pg_ctl -D "$pg_root/data" -m immediate stop >/dev/null 2>&1 || true
  if [ "$exit_code" -eq 0 ]; then
    rm -rf -- "$pg_root"
  else
    printf 'Backup/restore failed; logs retained at %s\n' "$pg_root" >&2
  fi
  return "$exit_code"
}
trap cleanup EXIT
mkdir "$pg_root/socket"

initdb -D "$pg_root/data" -A trust --no-locale >"$pg_root/init.log"
pg_ctl -D "$pg_root/data" -l "$pg_root/postgres.log" \
  -o "-k $pg_root/socket -p 55299 -h ''" start >/dev/null

psql_local=(psql -X -h "$pg_root/socket" -p 55299 -U "$(id -un)" -d postgres -v ON_ERROR_STOP=1)
"${psql_local[@]}" >"$pg_root/setup.log" <<'SQL'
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

for migration in "$repo_root"/supabase/migrations/*.sql; do
  "${psql_local[@]}" -1 -f "$migration" >>"$pg_root/replay.log" 2>&1
done
"${psql_local[@]}" -f "$repo_root/supabase/seed.sql" >>"$pg_root/replay.log" 2>&1
"${psql_local[@]}" -f "$repo_root/supabase/verify-seed.sql" >"$pg_root/source-verify.log" 2>&1
"${psql_local[@]}" -f "$repo_root/supabase/tests/s3_dba_06_hr_index_test.sql" >"$pg_root/source-index-test.log" 2>&1

cat >"$pg_root/pg_service.conf" <<CONF
[source]
host=$pg_root/socket
port=55299
user=$(id -un)
dbname=postgres
[target]
host=$pg_root/socket
port=55299
user=$(id -un)
dbname=hope_restore
CONF
export PGSERVICEFILE="$pg_root/pg_service.conf"

backup_file="$pg_root/hope-postgres.dump"
pg_dump --format=custom --file="$backup_file" --dbname='service=source' >"$pg_root/dump.log" 2>&1
pg_restore --list "$backup_file" >"$pg_root/archive.list"
grep -q 'employee_current_position' "$pg_root/archive.list"
grep -q 'jobhistory_active_jobcode_idx' "$pg_root/archive.list"

# Restore only into a fresh target database; never drop existing objects.
psql -X --dbname='service=source' -v ON_ERROR_STOP=1 \
  -c 'CREATE DATABASE hope_restore' >"$pg_root/create-target.log" 2>&1
pg_restore --no-owner --exit-on-error --single-transaction \
  --dbname='service=target' "$backup_file" >"$pg_root/restore.log" 2>&1

psql -X --dbname='service=target' -v ON_ERROR_STOP=1 \
  -f "$repo_root/supabase/verify-seed.sql" >"$pg_root/target-verify.log" 2>&1
psql -X --dbname='service=target' -v ON_ERROR_STOP=1 \
  -f "$repo_root/supabase/tests/s3_employee_current_position_test.sql" >"$pg_root/target-position-test.log" 2>&1
psql -X --dbname='service=target' -v ON_ERROR_STOP=1 \
  -f "$repo_root/supabase/tests/s3_dba_06_hr_index_test.sql" >"$pg_root/target-index-test.log" 2>&1

source_counts=$(psql -X --dbname='service=source' -At -v ON_ERROR_STOP=1 \
  -c "SELECT (SELECT count(*) FROM public.employee)||':'||(SELECT count(*) FROM public.jobhistory)||':'||(SELECT count(*) FROM public.rights_catalog)")
restored_target_counts=$(psql -X --dbname='service=target' -At -v ON_ERROR_STOP=1 \
  -c "SELECT (SELECT count(*) FROM public.employee)||':'||(SELECT count(*) FROM public.jobhistory)||':'||(SELECT count(*) FROM public.rights_catalog)")
if [ "$source_counts" != "$restored_target_counts" ]; then
  printf 'Source/restore counts differ: %s != %s\n' "$source_counts" "$restored_target_counts" >&2
  exit 1
fi

printf 'Local backup/restore passed; employee/jobhistory/rights counts: %s\n' "$source_counts"
