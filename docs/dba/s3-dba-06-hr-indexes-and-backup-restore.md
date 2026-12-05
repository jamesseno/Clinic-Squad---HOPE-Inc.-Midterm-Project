# S3-DBA-06 — HR indexes and backup/restore

**Issue:** [#98](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/98)

## Index review

The Job History primary key `(empno, jobcode, effdate)` cannot efficiently seek by Job Code because that column is not the leftmost key. The HR archive guard checks active Job History with `WHERE jobcode = ... AND NOT is_deleted`, so this task adds `jobhistory_active_jobcode_idx` on that predicate. The partial index excludes archived history and matches the guard's active-row condition.

The current-position lateral query filters by `empno`, effective date, and active history. The #82 migration's unique partial index on `(empno, effdate) WHERE NOT is_deleted` already serves that lookup. A local plan used `employee_pkey` and `jobhistory_active_employee_effective_date_unique`; no additional employee-history index was added.

Department and Sale child checks are covered in the shared staging integration by `jobhistory_deptcode_idx` and `sales_empno_idx` from the S3/S4 migrations in the integration base used by [PR #244](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/244). Those indexes are not in the #92-based task branch; this task does not duplicate them. Keep the #244 integration migration in the approved base when combining the task branches.

### Query-plan evidence

I replayed the migrations on a disposable PostgreSQL 17.11 cluster and inserted 5,000 synthetic Employees with 10,000 active Job History rows across 100 Jobs and Departments. The no-child Job archive probe, `SELECT EXISTS (... WHERE jobcode = 'N999' AND NOT is_deleted)`, changed from a sequential scan of 10,058 rows (115 shared buffers, about 0.62 ms) to an index-only scan (2 buffers, about 0.03 ms) with the new partial index. These timings are local fixture measurements; the plan shape is the rationale for the index.

## Non-production backup and restore

This procedure handles a PostgreSQL database dump only. Supabase Storage API objects are outside the database backup, and cluster-wide roles/passwords are not included in a `pg_dump` archive. Supabase's backup guide documents that distinction and recommends its CLI `db dump` for a manual logical backup; PostgreSQL documents custom archives and restoring them with `pg_restore`.

Use service profiles configured outside the repository. Put the host, port, database, user, and `sslmode=require` in a private libpq service file; keep any password in a private `.pgpass` file with mode `0600` or an approved credential manager. Do not place credentials in command arguments, environment dumps, shell history, tracked files, or the backup filename.

For a logical backup of an approved non-production database:

```bash
umask 077
backup_file="/approved/encrypted/location/hope-$(date -u +%Y%m%dT%H%M%SZ).dump"
pg_dump --format=custom --file="$backup_file" --dbname='service=hope_nonprod_source'
pg_restore --list "$backup_file" >/dev/null
```

Restore only into a newly created, empty non-production target whose required database roles already exist. Do not use `--clean` or `--create` against an existing project/database:

```bash
pg_restore --no-owner --exit-on-error --single-transaction \
  --dbname='service=hope_nonprod_restore' "$backup_file"
psql --dbname='service=hope_nonprod_restore' -v ON_ERROR_STOP=1 \
  -f supabase/verify-seed.sql
```

Review the verifier output and the target's expected row counts before using the restored database. The restore consumes the dump's SQL and object definitions, so only restore an archive from a trusted source. For hosted Supabase recovery, use the approved Supabase backup/migration workflow rather than this local test script.

Run the isolated test procedure from the repository root:

```bash
bash supabase/tests/run-backup-restore-local.sh
```

It creates a disposable PostgreSQL 17 cluster bound only to a Unix socket, applies the checked-out migrations and seed, creates a custom-format archive, restores it into a new empty database, and verifies the seed, index, and current-position view. It unsets inherited `PG*` connection variables and contains no hosted project credentials.

### Sources

- [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups)
- [Supabase: Restoring a downloaded backup locally](https://supabase.com/docs/guides/local-development/restoring-downloaded-backup)
- [PostgreSQL 17: pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html)
- [PostgreSQL 17: pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html)
