# Supabase team setup

This project uses the team's hosted Supabase project. Docker and a local Supabase stack are not required.

## Prerequisites

- Node.js 20 or newer
- Access to the team's Supabase project

## Database migrations

Supabase migration files are in `supabase/migrations/` and are applied in timestamp order. The initial migrations establish the HOPE business tables and the access-control schema:

- `20261118_hope_base_tables_and_sample_data.sql` creates the base business tables and sample records.
- `20261119084800_app_user_roles_modules_and_permissions.sql` creates auth-linked user profiles, roles, modules, the rights catalogue, and soft-deletable user permissions. It enables Row Level Security on these tables.
- `20261121002205_password_reset_token.sql` adds server-managed, hashed password reset tokens linked to application users.
- `20261121005600_role_permission_mapping.sql` adds the role-to-right mapping table.
- `20261122130000_sprint2_customer_product_access.sql` adds Customer/Product/Price row-level access policies, action guards, an as-of price lookup, and supporting indexes.
- `20261125090000_s3_employee_current_position.sql` adds a server-only view for each employee's latest effective job and department, including soft-deleted employees; employees without eligible history remain in the result.
- `20261125100000_s3_job_history_effective_date_unique.sql` prevents duplicate active job-history rows for the same employee and effective date.
- `20261121_audit_user_jwt_actor.sql` attributes audit rows to the signed-in Supabase Auth user.

## Applying everything through the SQL Editor

When the Supabase CLI cannot reach the project (for example, no database
password or access token is available), bundle every migration and the seed into
one file and paste it into the dashboard:

```powershell
npm run db:bundle
```

This writes `supabase/hosted-setup.generated.sql` (git-ignored). Open **SQL
Editor** in the Supabase dashboard, paste the whole file, and run it once
against a project that has no HOPE business tables yet. It applies the
migrations in timestamp order and then the seed. Because the seed converges on
rerun, running the bundle twice is safe for the catalogue, but the base
migration is not idempotent, so do not run it against a database that already
has the business tables.

`seed.sql` is configured as the Supabase seed file. It converges on rerun: it upserts the five core modules, three default roles, and the 40-right catalogue (36 guide rights plus four S4 Payment rights), prunes stale default-role grants, and inserts the fictional `D92*` HR demo fixtures. Birth dates are omitted and salary values are synthetic. Individual `user_permission` rows are never modified by the seed.

The base action names come from the *HOPE Sprint 1 From-Scratch Guide*, section 3.8 (printed pages 12-13): Customer 3, Product 6, Human Resources 13, Sales 7, Reports 7. S4 adds `view_payment`, `add_payment`, `edit_payment`, and `delete_payment`, bringing Sales to 11 rights and the catalogue to 40. Admin has all nine Customer, Product, and Price rights plus View Sale Detail and Employee management. Superadmin has all 40 rights, and User has no module rights by default. Other module rights, including Payment rights for Admin and User accounts, can be granted per user through the Rights dialog.

The supplied guide requires deliberately provisioned team Superadmins and one-time password setup, while keeping public signup behavior a separate decision. The team roster has been supplied separately and should be provided to the trusted provisioning script at runtime rather than committed to seed files. Do not put credentials, token values, or service-role keys in seed files or source control.

## Signup email verification

Public registration sends a six-digit Supabase Auth code to the applicant.
The signup form verifies the code while the workspace account stays pending.
The approval API checks the confirmed address before an Admin or Superadmin can
approve the account. Existing confirmed accounts and managed invitations keep
their current flow.

Before deploying the signup UI to a hosted project:

1. In Supabase Authentication, enable email signups and **Confirm email**.
2. Set the email OTP length to **6**. Update the **Confirm signup** email
   template with [confirm-signup.html](templates/confirm-signup.html). The app
   expects a code from `{{ .Token }}`; remove the confirmation link in this
   template so the signup uses the code-entry form.
3. Configure custom SMTP for delivery to ordinary applicants. Supabase's
   built-in sender is restricted to project team addresses by default.
4. Send a test registration to a mailbox you control before announcing the flow.

The local Supabase config enables confirmations and loads the same template.
If local Docker containers inherit an outbound HTTP proxy, include the
internal hostname serving the confirmation template in Auth's `NO_PROXY`
and `no_proxy` settings. Apply the settings when starting the Auth container.
Check the subject in Mailpit when diagnosing delivery. The default Supabase
confirmation message can appear if Auth cannot reach the custom template.
With the local app and stack running, `npm run verify:registration` reads the
test message from Mailpit on port 54324. Use `MAILPIT_URL` if your local stack
uses another port.

## Team Superadmin invitations

The repository includes a minimal Next.js invitation callback and password-setting page, plus a trusted, operator-run invitation script. Invitations use Supabase Auth's one-time invite link; the separate `password_reset_token` table is not used for initial account setup. The script uses the service-role key only in the local Node process, sends the invitation via Supabase Auth, and never prints the link or token. It skips any email that already has an Auth user or profile so existing accounts require explicit manual review.

1. Copy `.env.example` to `.env.local` and fill in the project's Supabase URL, anon key, service-role key, and app origin. `.env.local` is ignored by Git. Never use a production service-role key for this workflow unless the team has explicitly approved production provisioning.
2. Apply the reviewed migrations and seed to an authorized non-production project. Set the Supabase Auth **Site URL** to the app origin and add that origin's `/auth/callback` path to the Auth redirect allow list. For local development, `supabase/config.toml` allows localhost and 127.0.0.1 on port 3000.
3. Install dependencies and start the app:

   ```powershell
   npm install
   npm run dev
   ```

4. In a separate PowerShell terminal, set the roster only in the current process and run the invitation script. Replace the illustrative entries with the approved team roster; do not save it in a tracked file:

   ```powershell
   $env:TEAM_SUPERADMINS_JSON = '[{"first_name":"First","last_name":"Member","email":"member@example.com"}]'
   node --env-file=.env.local scripts/invite-superadmins.mjs
   Remove-Item Env:\TEAM_SUPERADMINS_JSON
   ```

5. Supabase Auth emails the one-time invitation link. The recipient opens it, reaches `/auth/callback`, and sets a password at `/set-password`. The link's validity and one-use behavior are managed by Supabase Auth. Configure SMTP and the invite email template in the Supabase project as needed; the default confirmation URL must preserve the redirect URL supplied by the script.

The invitation script sends real emails and creates Auth/profile records. Review the target project and roster before running it. Do not run it against Production merely to test. No invitation has been sent as part of this code change.

To apply and verify all migrations against a local Supabase database, start the local stack and reset its database from the repository root:

```powershell
npx --yes supabase@latest start
npx --yes supabase@latest db reset
```

`db reset` is destructive to the local database and reapplies every migration. It requires Docker; it does not change the hosted team project.

For an authorized non-production database where migrations have already been applied, run the seed from PowerShell with a securely configured `SUPABASE_DB_URL` and `psql` installed:

```powershell
psql "$env:SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/seed.sql
```

Run the read-only database verifier against that same authorized database:

```powershell
psql "$env:SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/verify-seed.sql
```

It raises an exception if the roles, modules, 40 module/action pairs, default role matrix, or synthetic HR demo fixtures/current-position result are incorrect, then prints profile counts so the Superadmin roster can be compared with the approved team list. The verifier does not modify data or send emails.

You can also inspect the seeded records in the SQL Editor:

```sql
SELECT module_code, module_name
FROM public.module
ORDER BY display_order;

SELECT m.module_name, count(rc.right_id) AS right_count
FROM public.module AS m
LEFT JOIN public.rights_catalog AS rc ON rc.module_id = m.module_id
GROUP BY m.module_id, m.module_name, m.display_order
ORDER BY m.display_order;

SELECT r.role_code, count(rp.right_id) AS right_count
FROM public.app_role AS r
LEFT JOIN public.role_permission AS rp ON rp.role_id = r.role_id
GROUP BY r.role_code
ORDER BY r.role_code;

SELECT count(*) AS total_rights FROM public.rights_catalog;
```

Expected counts are 40 total rights, 40 for Superadmin, 9 for Admin, and 0 for User by default. Only run this against a database you are authorized to modify; `db push --remote` targets the linked database and can change production.

## Offline verification

The seed catalogue can also be checked without Docker, credentials, or a database:

```powershell
npm install
npm run verify:seed
npm run typecheck
```

`verify:seed` parses `supabase/seed.sql` and confirms the three roles, five modules, 40 rights, Sprint 2 role defaults, absence of roster/credential material, and the presence of stale-grant cleanup. It prints `Seed verification: PASS` when all checks succeed. The database verifier above additionally checks the synthetic HR rows and current-position query. The S1 verification record captures the earlier seed state.

## First-time setup

From the repository root:

1. Sign in to the Supabase CLI:

   ```powershell
   npx --yes supabase@latest login
   ```

2. Link this checkout to the team project. Get the Reference ID from **Project Settings → General** in the Supabase dashboard:

   ```powershell
   npx --yes supabase@latest link --project-ref YOUR_PROJECT_REF
   ```

   Replace `YOUR_PROJECT_REF` with the actual Reference ID. Enter the database password only in the terminal if prompted.

## Pushing migrations

Only push migrations after the team has reviewed and approved them. This changes the hosted database.

Use this guarded wrapper on macOS/Linux or in Git Bash on Windows, from the repository root:

```bash
bash scripts/db-push.sh YOUR_PROJECT_REF
```

This is the only supported push path. It validates the explicit project ref and preserves
Supabase's confirmation prompt; it rejects target, confirmation, and password command-line
overrides. Enter a database password only in the CLI prompt. On Windows, run it from Git Bash
rather than PowerShell.

This command changes the hosted database. Do not run it until migrations have been reviewed and approved.

Never commit access tokens, database passwords, or other credentials.

## Running the database tests

The SQL tests in `supabase/tests/` are self-verifying: each one runs inside a
transaction that is rolled back, prints PASS/FAIL per case, and raises an
exception if anything failed.

Open the **SQL Editor** in the Supabase dashboard, paste the file, and press
**Run**. To run it from a terminal instead, use any Postgres client with the
database connection string:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/s1_dba_06_audit_user_test.sql
```

| Test file | Covers |
|---|---|
| `s1_dba_06_audit_user_test.sql` | `audit_user()` / `audit_log.action_by` record the logged-in user (S1-DBA-06) |
| `s1_dev_07_user_rights_audit_test.sql` | Per-user rights grants, revocations, restores, and their audit rows (S1-DEV-07) |
| `delete_managed_user_test.sql` | Account deletion role checks, Auth/profile and permission removal, and audit retention |
| `s3_app_user_employee_link_test.sql` | Optional employee identity link, manager assignment, FK integrity, no HR/salary right gain (#86) |
| `s2_customer_product_access_test.sql` | Customer/Product/Price rights, RLS denial, soft delete and restore, price-as-of (Sprint 2) |
| `s3_employee_current_position_test.sql` | Latest eligible job/department, deleted/future history exclusion, soft-deleted employees, employees without history, browser-role denial, and service-role access (Sprint 3) |
| `s3_job_history_effective_date_test.sql` | Unique active employee/effective-date pairs while retaining out-of-order historical entries (Sprint 3) |

## HR table access regression (#266)

Run an isolated PostgreSQL 17+ replay without Supabase credentials or Docker:

```bash
bash supabase/tests/run-hr-access-local.sh
```

This requires `initdb`, `pg_ctl` and `psql` on PATH. It creates a temporary,
Unix-socket-only cluster, applies every migration and the seed, runs
`verify-seed.sql`, `s3_hr_access_test.sql`, and
`s3_app_user_employee_link_test.sql`, checks fixture rollback, and stops
its cluster on exit. The printed temporary directory retains logs and the stopped
database for inspection. Its minimal `auth.users`/`auth.uid()` bootstrap and
broad default grants exercise database permissions; they do not test hosted
Supabase, JWT verification, PostgREST, or application routes.

Department, Job and Employee mutations require their matching action rights.
Their direct reads omit Status/Stamp, and Employee reads also omit birthdate.
Deleted rows require the matching delete right. Job History nonsensitive column
reads require `view_job_history`; salary, Status/Stamp, and **all direct writes**
remain unavailable to `anon`/`authenticated`. Protected Job History writes belong
to #241, and shaped Employee/administrative reads belong to their dedicated APIs.
The legacy HR `_active` views are unavailable to API roles and use invoker
permissions. The HR migration leaves the rights catalogue unchanged.

The HR parent child-check trigger alone uses owner privileges to see active
children hidden by RLS. It checks the actor's delete right, uses fixed qualified
queries, and grants no direct execution to API/service roles. Existing audit,
stamp, hard-delete and non-HR child-trigger behavior is retained. Shared audit-log
access is outside #266 and remains owned by #56/#68/#244.

See [S3-DBA-04 HR child-record delete checks](../docs/dba/s3-dba-04-hr-child-delete-checks.md)
for the parent/dependency matrix, restore behavior, and regression evidence.

## Optional account-to-employee link (#86)

`20261204175913_app_user_employee_link.sql` adds nullable
`public.app_user.empno VARCHAR(5)` referencing `public.employee(empno)` with
`ON DELETE SET NULL` and a nonunique `app_user_empno_idx` index. Existing accounts
and registration inserts keep `empno = NULL`; login still depends on the existing
account status, block flag, and role. There is no backfill and no employee-side
uniqueness requirement: multiple accounts may reference the same employee.

An invoker trigger with an empty search path requires an active, unblocked Admin
or Superadmin for a new non-null link. Existing `app_user` RLS still controls
which accounts the actor can update; a pending User cannot self-assign an
employee link during profile creation. Null inserts remain available to the
existing service-role registration flow. Null updates and unchanged links defer
to existing update authorization, preserving account updates and FK cleanup.
The trigger function has no direct execution grant to API or service roles.

This is identity metadata only: linking creates no `user_permission` or
`role_permission` grants and conveys no HR, Job History, or salary access.
Invalid employee numbers fail the FK. The FK specifies `SET NULL` for a future
authorized hard deletion, but current Employee hard-delete guards remain in
place; soft deletion retains the association. The regression checks that FK
action through `pg_constraint` and exercises the hard-delete denial without
disabling the guard. Runtime `SET NULL` is unreachable under the current delete
contract and is not exercised by the suite.

To roll back before any links are populated, drop the new trigger, guard
function, index, and column (which drops its FK). Preserve/export non-null links
before removing the column in any populated database. No hosted apply is part
of this change.

## How the audit trail identifies the user

`audit_user()` is the single place that decides who gets written to
`audit_log.action_by` and to the `stamp` column. It resolves, in order:

1. `app.username`, but only for trusted SQL sessions (never for the `anon` or
   `authenticated` API roles, so a browser client cannot spoof the actor).
2. `app_user.username` for the JWT subject, once that table exists.
3. The JWT `email` claim of the logged-in Supabase Auth user.
4. The JWT `sub` claim (the auth user id).
5. `session_user`, for psql, migrations, and the service role.

The result is capped at 50 characters to fit `audit_log.action_by`.
