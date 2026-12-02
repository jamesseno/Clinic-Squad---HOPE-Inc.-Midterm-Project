# S3-TST-04 — Salary visibility and HR per-right verification

Issue: #97

Status: 27/27 SQL assertions passed on 2026-12-02 in a disposable PostgreSQL 17.11 clone. The run used the staging base, PR #230's Job History privacy migration, the S4-DBA-06 audit/child hardening migrations, and both S3-DBA-08 view/RPC migrations. The harness used synthetic Auth roles and modeled Supabase API-role grants. No hosted project was contacted; live default privileges remain unverified.

The earlier run without `security_invoker` reproduced salary leaks in cases 4 and 24: both an employee reader with `add_employee` and a user with no HR rights read sentinel salary `123456.78` through `employee_current_job`. The DBA privacy migration changed the view to `security_invoker=true`, and both assertions now pass. Direct soft-delete `UPDATE`s also failed after the read policy became active-only, so this suite now verifies the exact-right write RPC contract instead.

Use synthetic accounts and an employee with a distinctive salary such as 123456.78. Run against a disposable, non-production database. The SQL suite rolls back its fixtures.

## Rights matrix

| Account | Rights | Expected read | Expected write |
|---|---|---|---|
| Unauthenticated | None | No employee or Job History data | All requests denied |
| No HR access | None | No HR data | All requests denied |
| Employee access | add_employee | Employee profile only; no Job History or salary | Job History actions denied |
| Add only | add_job_history | No Job History or salary | Add only |
| Edit only | edit_job_history | No Job History or salary | Salary update through `update_job_history_salary`; no row returned |
| Delete only | delete_job_history | No Job History or salary | Delete/restore through `set_job_history_deleted`; no row returned |
| View only | view_job_history | Active Job History and salary | Add, edit, delete, and restore denied |
| View + add | view_job_history, add_job_history | Active Job History and salary | Add allowed; edit/delete/restore denied |
| View + edit | view_job_history, edit_job_history | Active Job History and salary | Edit allowed; add/delete/restore denied |
| View + delete | view_job_history, delete_job_history | Active Job History and salary | Delete/restore allowed; add/edit denied |
| Full Job History | view, add, edit, delete Job History rights | Active Job History and salary | All four actions allowed |

The edit-only and delete-only SQL accounts verify that their exact-right RPC mutations succeed without making the affected Job History row readable. The RPCs return no protected row data.

## Application and API cases

Run each case with the account's real session cookie against the task's implementation head.

| Case | Path or action | Expected |
|---|---|---|
| A01 | Open /employees without a session; call GET /api/employees and GET /api/employees/{empno}/jobs directly | The page route may return its client shell; after the employee API returns 401, the browser navigates to /. Both direct API requests return 401, and neither the shell nor API responses contain the sentinel salary |
| A02 | Open /employees as an employee reader; inspect the list, profile, page source, Network responses, and GET /rest/v1/employee_current_job directly | Employee details may appear; Job History and salary must not. GET /api/employees may return currentJob.salary as null or omit it; the direct Supabase REST response must not expose the sentinel salary |
| A03 | Call GET /api/employees/{empno}/jobs directly without view_job_history | 403; no salary in the response |
| A04 | Open an employee profile as a view-only user | Job History and salary appear; add/edit/delete/restore controls are absent |
| A05 | Call POST /api/employees/{empno}/jobs as add-only, without view_job_history | Add right alone creates the entry without a `RETURNING` row; the response contains no salary or Job History row. GET remains denied |
| A06 | As view + add, call POST, PATCH, DELETE, and restore directly | Only POST succeeds; the other actions are denied |
| A07 | As view + edit, call POST, PATCH, DELETE, and restore directly | Only PATCH succeeds |
| A08 | As view + delete, call POST, PATCH, DELETE, and restore directly | Only delete and restore succeed |
| A09 | As full Job History, repeat read and write operations | All succeed and return the permitted salary |
| A10 | Remove view_job_history while the account remains signed in, reload /employees, and repeat A02–A03 | Salary and history disappear immediately; cached UI state does not authorize API reads |
| A11 | PATCH salary as edit-only without view_job_history | `update_job_history_salary` succeeds; response contains no Job History row or salary |
| A12 | DELETE and restore as delete-only without view_job_history | `set_job_history_deleted` succeeds; response contains no Job History row or salary |
| A13 | Call either write RPC as an authenticated user with no HR action right | 403; the row remains unchanged |

The current employee profile is a panel on /employees rather than a separate deep-link page. Exercise direct access through the API URLs above; do not treat the profile panel alone as an authorization boundary.

## Database execution

Run after the migrations, `supabase/seed.sql`, and these security migrations:

- `20261127120000_sprint3_employee_current_job_view_privacy.sql`
- The S4-DBA-06 audit/child hardening migrations, including `20261201104734_child_active_parent_race_guard.sql`
- `20261202062836_s3_dba08_jobhistory_write_rpcs_and_current_view.sql`

    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/s3_tst_04_salary_hr_permissions_test.sql

Use only a disposable database URL. Never point this command at the hosted production database.

The SQL suite covers direct authenticated reads, salary visibility through `employee_current_job`, independent Job History action rights, and write-only/no-right RPC calls. It prints all 27 assertions and exits nonzero when any assertion fails. The route unit tests in `s3-dev-08/tests/job-history-rpc-route.test.ts` use mocked Supabase clients; real session cookies, browser payloads, and report RPCs remain unverified. Run A01–A13 against the same implementation SHA before accepting the task.
