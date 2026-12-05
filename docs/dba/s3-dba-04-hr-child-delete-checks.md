# S3-DBA-04 — HR child-record delete checks

**Issue:** [#90](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/90)

The HR access migration rejects a soft-delete transition when a parent still
has active children. The check runs in the database so row-level security
cannot hide a dependency from a caller with delete-only rights.

| Row being archived | Active dependency that blocks it |
|---|---|
| Employee | Job History row for the employee, or a Sale for the employee |
| Department | Job History row for the department |
| Job | Job History row for the job |

Only active child rows block archiving. Historical rows remain in place when a
parent is archived or restored. A matching `delete_employee`,
`delete_department`, or `delete_job` right is required for either status
transition; direct hard deletes remain denied.

## Failure and restore behavior

The guard raises SQLSTATE `P0001` with a generic active-related-records
message. The shared API error mapper turns this into HTTP 409 with
“This record cannot be deleted while active related records exist.” The
Employee archive flow in [#91](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/91)
should show that conflict without naming or returning the related records.

Restore changes the parent's `is_deleted` flag back to false. It does not
rewrite Job History or Sale rows; the tests confirm successful archive and
restore after blocking children have been soft-deleted. Existing audit and
stamp behavior remains in effect for these transitions.

## Regression evidence

The executable cases already live in `supabase/tests/s3_hr_access_test.sql`:

- Active Job History blocks Department, Job, and Employee archive with
  SQLSTATE `P0001`.
- An active Sale also blocks Employee archive.
- After the fixture dependencies are soft-deleted, each of the three parent
  records can be archived and restored; the restore audit stamps are checked.
- Direct hard deletes remain denied.

Run the isolated replay from the repository root:

```bash
bash supabase/tests/run-hr-access-local.sh
```

The runner creates a temporary Unix-socket-only PostgreSQL cluster, applies all
migrations and the seed, runs the regression suite, verifies seed state and
fixture rollback, then stops the local cluster. It does not connect to a hosted
Supabase project. The merged-base replay passed 113 HR regression assertions
and 29 account-to-employee link assertions.
