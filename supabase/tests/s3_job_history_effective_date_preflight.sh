#!/usr/bin/env bash
# Run after main migrations and seed, before HR and the effective-date index migration.
# Requires a dedicated local PostgreSQL 17.11 Unix-socket database with TCP disabled.
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
migration="${script_dir}/../migrations/20261125100000_s3_job_history_effective_date_unique.sql"
: "${PGHOST:?Set PGHOST to a local Unix-socket directory}"
: "${PGPORT:?Set PGPORT to the disposable PostgreSQL port}"
: "${PGUSER:?Set PGUSER to the disposable database owner}"
: "${PGDATABASE:?Set PGDATABASE to s3_dba02_preflight_disposable}"

if [[ "$PGHOST" != /* || "$PGDATABASE" != "s3_dba02_preflight_disposable" ]]; then
    printf 'Refusing non-disposable target (PGHOST must be a socket path; PGDATABASE must be s3_dba02_preflight_disposable).\n' >&2
    exit 2
fi

psql_args=(-X -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" -v ON_ERROR_STOP=1)
environment_ok="$(psql "${psql_args[@]}" -At -c "SELECT current_setting('server_version') = '17.11' AND current_setting('listen_addresses') = '' AND inet_server_addr() IS NULL")"
if [[ "$environment_ok" != "t" ]]; then
    printf 'Requires PostgreSQL 17.11 over a Unix socket with TCP disabled.\n' >&2
    exit 2
fi

schema_state="$(psql "${psql_args[@]}" -At -c "SELECT to_regclass('public.jobhistory') IS NOT NULL AND to_regclass('public.employee') IS NOT NULL AND to_regclass('public.jobhistory_active_employee_effective_date_unique') IS NULL AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid = 'public.jobhistory'::regclass AND tgname IN ('jobhistory_hr_guard', 'jobhistory_no_dup_effdate'))")"
if [[ "$schema_state" != "t" ]]; then
    printf 'Requires main/seed schema before the HR duplicate trigger and before the effective-date index migration.\n' >&2
    exit 2
fi

case_sql="$(mktemp)"
log_file="$(mktemp)"
trap 'rm -f -- "$case_sql" "$log_file"' EXIT

cat > "$case_sql" <<'SQL'
\set ON_ERROR_STOP on
\set VERBOSITY verbose
BEGIN;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.employee WHERE empno = 'Z9982') THEN
        RAISE EXCEPTION 'Legacy preflight fixture Z9982 already exists.';
    END IF;
END
$$;
INSERT INTO public.employee (empno, lastname, firstname, gender, birthdate, hiredate)
VALUES ('Z9982', 'Legacy', 'Duplicate', 'F', DATE '1990-01-01', DATE '2010-01-01');
INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
VALUES
    ('Z9982', 'PR1', DATE '2020-01-01', 40000, 'IT'),
    ('Z9982', 'PR2', DATE '2020-01-01', 45000, 'IT');
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'Z9982' AND effdate = DATE '2020-01-01' AND NOT is_deleted
        GROUP BY empno, effdate HAVING count(*) = 2
    ) THEN
        RAISE EXCEPTION 'Legacy duplicate fixture was not created.';
    END IF;
END
$$;
SQL
printf '\\i %s\nROLLBACK;\n' "$migration" >> "$case_sql"

if psql "${psql_args[@]}" -f "$case_sql" >"$log_file" 2>&1; then
    cat "$log_file" >&2
    printf 'Expected the migration preflight to reject legacy duplicates.\n' >&2
    exit 1
fi

if ! grep -Fq 'P0001: Cannot enforce one active job-history row per employee and effective date; resolve existing duplicates first.' "$log_file"; then
    cat "$log_file" >&2
    printf 'Migration failed for a reason other than the expected duplicate preflight.\n' >&2
    exit 1
fi

rollback_ok="$(psql "${psql_args[@]}" -At -c "SELECT to_regclass('public.jobhistory_active_employee_effective_date_unique') IS NULL AND NOT EXISTS (SELECT 1 FROM public.employee WHERE empno = 'Z9982') AND NOT EXISTS (SELECT 1 FROM public.jobhistory WHERE empno = 'Z9982')")"
if [[ "$rollback_ok" != "t" ]]; then
    printf 'Preflight failure left the index or legacy test fixture behind.\n' >&2
    exit 1
fi

printf 'PASS: migration preflight rejected legacy duplicates with SQLSTATE P0001; transaction fixtures rolled back.\n'
