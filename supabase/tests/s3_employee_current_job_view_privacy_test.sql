-- Regression test for Job History reads, writes, and current-position salary privacy.
-- Run after the HR access migrations and seed in a disposable database.
-- All fixture rows and rights are rolled back at the end.

BEGIN;

CREATE TEMP TABLE _s3_employee_current_job_results (
    id integer PRIMARY KEY,
    name text NOT NULL,
    ok boolean NOT NULL,
    detail text NOT NULL
);

CREATE OR REPLACE FUNCTION pg_temp.check(
    p_id integer,
    p_name text,
    p_ok boolean,
    p_detail text
)
RETURNS void
LANGUAGE sql
AS $$
    INSERT INTO pg_temp._s3_employee_current_job_results (id, name, ok, detail)
    VALUES (p_id, p_name, p_ok, p_detail)
    ON CONFLICT (id) DO UPDATE
    SET name = EXCLUDED.name,
        ok = EXCLUDED.ok,
        detail = EXCLUDED.detail;
$$;

CREATE OR REPLACE FUNCTION pg_temp.capture_hr_mutation(p_key text, p_sql text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
    v_rows integer;
    v_state text;
    v_message text;
BEGIN
    EXECUTE p_sql;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    PERFORM set_config('s3_view_privacy.' || p_key || '_rows', v_rows::text, true);
    PERFORM set_config('s3_view_privacy.' || p_key || '_sqlstate', '', true);
    PERFORM set_config('s3_view_privacy.' || p_key || '_message', '', true);
EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS
        v_state = RETURNED_SQLSTATE,
        v_message = MESSAGE_TEXT;
    PERFORM set_config('s3_view_privacy.' || p_key || '_rows', '-1', true);
    PERFORM set_config('s3_view_privacy.' || p_key || '_sqlstate', v_state, true);
    PERFORM set_config('s3_view_privacy.' || p_key || '_message', v_message, true);
END
$$;

INSERT INTO auth.users (id, email) VALUES
    ('eeeeeeee-0000-4000-8000-000000000031', 's3-view-privacy-add@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000032', 's3-view-privacy-read@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000033', 's3-view-privacy-fixture@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000034', 's3-view-privacy-history-add@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000035', 's3-view-privacy-history-edit@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000036', 's3-view-privacy-history-delete@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000037', 's3-view-privacy-history-view-delete@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000038', 's3-view-privacy-history-admin@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000039', 's3-view-privacy-admin-no-history@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000040', 's3-view-privacy-history-superadmin@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000041', 's3-view-privacy-history-edit-authorized@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000042', 's3-view-privacy-history-admin-delete@hope.example')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_user (
    id, email, first_name, last_name, role_id, account_status, is_blocked
)
SELECT v.id, v.email, v.first_name, v.last_name, r.role_id, 'active', false
FROM (
    VALUES
      ('eeeeeeee-0000-4000-8000-000000000031'::uuid, 's3-view-privacy-add@hope.example', 'Add', 'Employee', 'user'),
      ('eeeeeeee-0000-4000-8000-000000000032'::uuid, 's3-view-privacy-read@hope.example', 'View', 'History', 'user'),
      ('eeeeeeee-0000-4000-8000-000000000033'::uuid, 's3-view-privacy-fixture@hope.example', 'Fixture', 'Writer', 'superadmin'),
      ('eeeeeeee-0000-4000-8000-000000000034'::uuid, 's3-view-privacy-history-add@hope.example', 'History Add', 'Only', 'user'),
      ('eeeeeeee-0000-4000-8000-000000000035'::uuid, 's3-view-privacy-history-edit@hope.example', 'History Edit', 'Only', 'user'),
      ('eeeeeeee-0000-4000-8000-000000000036'::uuid, 's3-view-privacy-history-delete@hope.example', 'History Delete', 'Only', 'user'),
      ('eeeeeeee-0000-4000-8000-000000000037'::uuid, 's3-view-privacy-history-view-delete@hope.example', 'History View', 'Delete', 'user'),
      ('eeeeeeee-0000-4000-8000-000000000038'::uuid, 's3-view-privacy-history-admin@hope.example', 'History View', 'Admin', 'admin'),
      ('eeeeeeee-0000-4000-8000-000000000039'::uuid, 's3-view-privacy-admin-no-history@hope.example', 'Admin', 'No History', 'admin'),
      ('eeeeeeee-0000-4000-8000-000000000040'::uuid, 's3-view-privacy-history-superadmin@hope.example', 'History View', 'Superadmin', 'superadmin'),
      ('eeeeeeee-0000-4000-8000-000000000041'::uuid, 's3-view-privacy-history-edit-authorized@hope.example', 'History Edit', 'Authorized', 'user'),
      ('eeeeeeee-0000-4000-8000-000000000042'::uuid, 's3-view-privacy-history-admin-delete@hope.example', 'History Delete', 'Admin', 'admin')
) AS v(id, email, first_name, last_name, role_code)
JOIN public.app_role AS r ON r.role_code = v.role_code
ON CONFLICT (id) DO UPDATE
SET role_id = EXCLUDED.role_id,
    account_status = 'active',
    is_blocked = false;

INSERT INTO public.user_permission (user_id, right_id)
SELECT v.user_id, rc.right_id
FROM (
    VALUES
      ('eeeeeeee-0000-4000-8000-000000000031'::uuid, 'add_employee'),
      ('eeeeeeee-0000-4000-8000-000000000032'::uuid, 'view_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000034'::uuid, 'add_employee'),
      ('eeeeeeee-0000-4000-8000-000000000034'::uuid, 'add_job'),
      ('eeeeeeee-0000-4000-8000-000000000034'::uuid, 'add_department'),
      ('eeeeeeee-0000-4000-8000-000000000034'::uuid, 'add_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000035'::uuid, 'add_employee'),
      ('eeeeeeee-0000-4000-8000-000000000035'::uuid, 'add_job'),
      ('eeeeeeee-0000-4000-8000-000000000035'::uuid, 'add_department'),
      ('eeeeeeee-0000-4000-8000-000000000035'::uuid, 'edit_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000036'::uuid, 'add_employee'),
      ('eeeeeeee-0000-4000-8000-000000000036'::uuid, 'add_job'),
      ('eeeeeeee-0000-4000-8000-000000000036'::uuid, 'add_department'),
      ('eeeeeeee-0000-4000-8000-000000000036'::uuid, 'delete_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000037'::uuid, 'add_employee'),
      ('eeeeeeee-0000-4000-8000-000000000037'::uuid, 'add_job'),
      ('eeeeeeee-0000-4000-8000-000000000037'::uuid, 'add_department'),
      ('eeeeeeee-0000-4000-8000-000000000037'::uuid, 'view_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000037'::uuid, 'delete_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000038'::uuid, 'view_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000040'::uuid, 'view_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000041'::uuid, 'add_employee'),
      ('eeeeeeee-0000-4000-8000-000000000041'::uuid, 'add_job'),
      ('eeeeeeee-0000-4000-8000-000000000041'::uuid, 'add_department'),
      ('eeeeeeee-0000-4000-8000-000000000041'::uuid, 'view_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000041'::uuid, 'edit_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000042'::uuid, 'view_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000042'::uuid, 'delete_job_history')
) AS v(user_id, right_code)
JOIN public.rights_catalog AS rc
  ON rc.right_code = v.right_code
 AND rc.is_active
ON CONFLICT (user_id, right_id) DO UPDATE
SET is_deleted = false,
    deleted_at = NULL;

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000033","email":"s3-view-privacy-fixture@hope.example","role":"authenticated"}';
INSERT INTO public.job (jobcode, jobdesc, is_deleted, stamp)
VALUES
    ('TST1', 'Unrelated job', false, 'S3-DBA-08 fixture'),
    ('TST2', 'Retained Job', false, 'S3-DBA-08 fixture')
ON CONFLICT (jobcode) DO NOTHING;
INSERT INTO public.department (deptcode, deptname, is_deleted, stamp)
VALUES
    ('TST', 'Unrelated', false, 'S3-DBA-08 fixture'),
    ('DTH', 'Retained Dept', false, 'S3-DBA-08 fixture')
ON CONFLICT (deptcode) DO NOTHING;
INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
VALUES
    ('00001', 'PR2', (now() AT TIME ZONE 'Asia/Manila')::date - 1, 123456.78, 'IT'),
    ('00001', 'TST2', (now() AT TIME ZONE 'Asia/Manila')::date + 1, 33333.33, 'DTH');
INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode, is_deleted)
VALUES ('00001', 'TST2', '2011-01-01', 22222.22, 'DTH', true);

-- Isolate fixture role grants so label access comes only from visible history.
DELETE FROM public.role_permission AS rp
USING public.app_role AS role, public.rights_catalog AS rc
WHERE rp.role_id = role.role_id
  AND rp.right_id = rc.right_id
  AND role.role_code IN ('admin', 'superadmin')
  AND rc.right_code IN (
      'view_job_history', 'delete_job_history',
      'view_job', 'add_job', 'edit_job', 'delete_job',
      'view_department', 'add_department', 'edit_department', 'delete_department'
  );

SELECT pg_temp.check(
    1,
    'employee_current_job uses caller privileges',
    (
        SELECT 'security_invoker=true' = ANY (COALESCE(reloptions, ARRAY[]::text[]))
        FROM pg_catalog.pg_class
        WHERE oid = 'public.employee_current_job'::regclass
    ),
    'The view must apply the querying role’s Job History RLS policy.'
);
SELECT pg_temp.check(
    13,
    'authenticated can select employee_current_job',
    has_table_privilege('authenticated', 'public.employee_current_job', 'SELECT'),
    'The secured invoker view must be granted to the authenticated app role.'
);
SELECT pg_temp.check(
    14,
    'anon cannot select employee_current_job',
    NOT has_table_privilege('anon', 'public.employee_current_job', 'SELECT'),
    'The HR view must not be exposed to signed-out requests.'
);

-- An add_employee-only account can still perform its independent HR action,
-- but cannot read salary through the view or the base table.
SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000031","email":"s3-view-privacy-add@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;

SELECT set_config(
    's3_view_privacy.add_view_salary_visible',
    EXISTS (
        SELECT 1 FROM public.employee_current_job
        WHERE empno = '00001'
    )::text,
    true
);
SELECT set_config(
    's3_view_privacy.add_table_salary_visible',
    EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = '00001' AND salary = 123456.78
    )::text,
    true
);
SELECT set_config('s3_view_privacy.add_employee_right', app_private.has_right('add_employee')::text, true);
RESET ROLE;
-- The fixture actor is preserved in JWT claims; use the disposable owner for
-- this insert because the base audit trigger lacks authenticated INSERT access.
SET LOCAL ROLE postgres;
INSERT INTO public.employee (empno, lastname, firstname, gender, hiredate)
VALUES ('TDB08', 'Privacy', 'Regression', 'F', CURRENT_DATE);
RESET ROLE;

SELECT pg_temp.check(
    2,
    'add_employee-only cannot read salary through employee_current_job',
    current_setting('s3_view_privacy.add_view_salary_visible') = 'false',
    'The view must not expose the salary without view_job_history.'
);
SELECT pg_temp.check(
    3,
    'add_employee-only cannot read salary from jobhistory',
    current_setting('s3_view_privacy.add_table_salary_visible') = 'false',
    'The base table must not expose the salary without view_job_history.'
);
SELECT pg_temp.check(
    4,
    'add_employee-only can still add an employee',
    current_setting('s3_view_privacy.add_employee_right') = 'true'
    AND EXISTS (SELECT 1 FROM public.employee WHERE empno = 'TDB08')
    AND EXISTS (
        SELECT 1 FROM pg_catalog.pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'employee'
          AND policyname = 'employee_add'
          AND with_check ILIKE '%add_employee%'
    ),
    'The independent add_employee right and insert policy remain intact.'
);

-- Canonical employee/job/department action rights let these users resolve
-- unrelated catalog rows while their Job History action remains write-only.
SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000034","email":"s3-view-privacy-history-add@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT set_config(
    's3_view_privacy.history_add_view_visible',
    EXISTS (SELECT 1 FROM public.employee_current_job WHERE empno = '00001')::text,
    true
);
SELECT set_config(
    's3_view_privacy.history_add_table_visible',
    EXISTS (SELECT 1 FROM public.jobhistory WHERE empno = '00001' AND salary = 123456.78)::text,
    true
);
SELECT set_config(
    's3_view_privacy.history_add_deleted_visible',
    EXISTS (SELECT 1 FROM public.jobhistory WHERE empno = '00001' AND jobcode = 'TST2' AND salary = 22222.22)::text,
    true
);
SELECT set_config('s3_view_privacy.history_add_right', app_private.has_right('add_job_history')::text, true);
SELECT set_config('s3_view_privacy.history_add_view_right', app_private.has_right('view_job_history')::text, true);
SELECT set_config(
    's3_view_privacy.history_add_unrelated_catalog_visible',
    (EXISTS (SELECT 1 FROM public.job WHERE jobcode = 'TST1')
     AND EXISTS (SELECT 1 FROM public.department WHERE deptcode = 'TST'))::text,
    true
);
RESET ROLE;
SELECT pg_temp.check(
    7,
    'add_job_history-only cannot read salary through employee_current_job',
    current_setting('s3_view_privacy.history_add_view_visible') = 'false',
    'A write right must not authorize Job History or salary reads through the view.'
);
SELECT pg_temp.check(
    8,
    'add_job_history-only cannot read salary from jobhistory',
    current_setting('s3_view_privacy.history_add_table_visible') = 'false',
    'A write right must not authorize Job History or salary reads from the table.'
);
SELECT pg_temp.check(
    21,
    'add_job_history stays a mutation right and independent catalog reads remain intact',
    current_setting('s3_view_privacy.history_add_right') = 'true'
    AND current_setting('s3_view_privacy.history_add_view_right') = 'false'
    AND current_setting('s3_view_privacy.history_add_unrelated_catalog_visible') = 'true',
    'The write right remains separate from history reads and view_job/view_department retain their own access.'
);
SELECT pg_temp.check(
    22,
    'add_job_history-only cannot read retained deleted history',
    current_setting('s3_view_privacy.history_add_deleted_visible') = 'false',
    'An add right does not grant access to archived salary rows.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000035","email":"s3-view-privacy-history-edit@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT set_config(
    's3_view_privacy.history_edit_view_visible',
    EXISTS (SELECT 1 FROM public.employee_current_job WHERE empno = '00001')::text,
    true
);
SELECT set_config(
    's3_view_privacy.history_edit_table_visible',
    EXISTS (SELECT 1 FROM public.jobhistory WHERE empno = '00001' AND salary = 123456.78)::text,
    true
);
SELECT set_config(
    's3_view_privacy.history_edit_deleted_visible',
    EXISTS (SELECT 1 FROM public.jobhistory WHERE empno = '00001' AND jobcode = 'TST2' AND salary = 22222.22)::text,
    true
);
SELECT set_config('s3_view_privacy.history_edit_right', app_private.has_right('edit_job_history')::text, true);
SELECT set_config('s3_view_privacy.history_edit_view_right', app_private.has_right('view_job_history')::text, true);
RESET ROLE;
SELECT pg_temp.check(
    9,
    'edit_job_history-only cannot read salary through employee_current_job',
    current_setting('s3_view_privacy.history_edit_view_visible') = 'false',
    'A write right must not authorize Job History or salary reads through the view.'
);
SELECT pg_temp.check(
    10,
    'edit_job_history-only cannot read salary from jobhistory',
    current_setting('s3_view_privacy.history_edit_table_visible') = 'false',
    'A write right must not authorize Job History or salary reads from the table.'
);
SELECT pg_temp.check(
    23,
    'edit_job_history remains separate from the history read right',
    current_setting('s3_view_privacy.history_edit_right') = 'true'
    AND current_setting('s3_view_privacy.history_edit_view_right') = 'false'
    AND current_setting('s3_view_privacy.history_edit_deleted_visible') = 'false',
    'An edit right does not grant access to active or archived salary rows.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000036","email":"s3-view-privacy-history-delete@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT set_config(
    's3_view_privacy.history_delete_view_visible',
    EXISTS (SELECT 1 FROM public.employee_current_job WHERE empno = '00001')::text,
    true
);
SELECT set_config(
    's3_view_privacy.history_delete_table_visible',
    EXISTS (SELECT 1 FROM public.jobhistory WHERE empno = '00001' AND salary = 123456.78)::text,
    true
);
SELECT set_config('s3_view_privacy.history_delete_right', app_private.has_right('delete_job_history')::text, true);
SELECT set_config('s3_view_privacy.history_delete_view_right', app_private.has_right('view_job_history')::text, true);
RESET ROLE;
SELECT pg_temp.check(
    11,
    'delete_job_history-only cannot read salary through employee_current_job',
    current_setting('s3_view_privacy.history_delete_view_visible') = 'false',
    'A write right must not authorize Job History or salary reads through the view.'
);
SELECT pg_temp.check(
    12,
    'delete_job_history-only cannot read salary from jobhistory',
    current_setting('s3_view_privacy.history_delete_table_visible') = 'false',
    'A write right must not authorize Job History or salary reads from the table.'
);

-- The explicit history right alone continues to authorize the full current-job
-- view, including the joined job and department labels.
SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000032","email":"s3-view-privacy-read@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;

SELECT set_config(
    's3_view_privacy.reader_view_salary_visible',
    EXISTS (
        SELECT 1 FROM public.employee_current_job
        WHERE empno = '00001'
          AND jobcode = 'PR2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 1
          AND salary = 123456.78
          AND jobdesc IS NOT NULL
          AND deptname IS NOT NULL
    )::text,
    true
);
SELECT set_config(
    's3_view_privacy.reader_table_salary_visible',
    EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = '00001' AND salary = 123456.78
    )::text,
    true
);
SELECT set_config(
    's3_view_privacy.reader_unrelated_job_visible',
    EXISTS (SELECT 1 FROM public.job WHERE jobcode = 'TST1')::text,
    true
);
SELECT set_config(
    's3_view_privacy.reader_unrelated_department_visible',
    EXISTS (SELECT 1 FROM public.department WHERE deptcode = 'TST')::text,
    true
);
SELECT set_config(
    's3_view_privacy.reader_deleted_history_visible',
    EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = '00001' AND jobcode = 'TST2' AND effdate = '2011-01-01' AND salary = 22222.22
    )::text,
    true
);
SELECT set_config(
    's3_view_privacy.reader_deleted_history_labels_visible',
    EXISTS (
        SELECT 1
        FROM public.jobhistory AS history
        JOIN public.job AS job USING (jobcode)
        JOIN public.department AS department USING (deptcode)
        WHERE history.empno = '00001'
          AND history.jobcode = 'TST2'
          AND history.effdate = '2011-01-01'
          AND job.jobdesc = 'Retained Job'
          AND department.deptname = 'Retained Dept'
    )::text,
    true
);
SELECT set_config('s3_view_privacy.reader_view_right', app_private.has_right('view_job_history')::text, true);
SELECT set_config('s3_view_privacy.reader_delete_right', app_private.has_right('delete_job_history')::text, true);
SELECT set_config('s3_view_privacy.reader_role', app_private.current_role_code(), true);
SELECT set_config(
    's3_view_privacy.reader_current_future_visible',
    EXISTS (
        SELECT 1 FROM public.employee_current_job
        WHERE empno = '00001'
          AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date + 1
    )::text,
    true
);
RESET ROLE;

SELECT pg_temp.check(
    5,
    'view_job_history still reads salary through employee_current_job',
    current_setting('s3_view_privacy.reader_view_salary_visible') = 'true',
    'The explicit history right must see the current salary and joined labels.'
);
SELECT pg_temp.check(
    45,
    'employee_current_job selects the latest assignment effective by Manila today',
    EXISTS (
        SELECT 1 FROM public.employee_current_job
        WHERE empno = '00001'
          AND jobcode = 'PR2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 1
          AND salary = 123456.78
    )
    AND current_setting('s3_view_privacy.reader_current_future_visible') = 'false',
    'A future active assignment is not the current position.'
);
SELECT pg_temp.check(
    6,
    'view_job_history still reads salary from jobhistory',
    current_setting('s3_view_privacy.reader_table_salary_visible') = 'true',
    'The explicit history right must retain its authorized base-table path.'
);
SELECT pg_temp.check(
    15,
    'view_job_history cannot read unrelated job catalog rows',
    current_setting('s3_view_privacy.reader_unrelated_job_visible') = 'false',
    'History access may resolve referenced labels but must not expose the entire job catalog.'
);
SELECT pg_temp.check(
    16,
    'view_job_history cannot read unrelated department catalog rows',
    current_setting('s3_view_privacy.reader_unrelated_department_visible') = 'false',
    'History access may resolve referenced labels but must not expose the entire department catalog.'
);
SELECT pg_temp.check(
    17,
    'User with view_job_history reads active history only',
    current_setting('s3_view_privacy.reader_view_right') = 'true'
    AND current_setting('s3_view_privacy.reader_delete_right') = 'false'
    AND current_setting('s3_view_privacy.reader_role') = 'user'
    AND current_setting('s3_view_privacy.reader_deleted_history_visible') = 'false',
    'A User with the history-view right sees active rows; only Admin and Superadmin may see soft-deleted rows.'
);
SELECT pg_temp.check(
    24,
    'User cannot resolve labels referenced only by deleted history',
    current_setting('s3_view_privacy.reader_deleted_history_labels_visible') = 'false'
    AND current_setting('s3_view_privacy.reader_unrelated_job_visible') = 'false'
    AND current_setting('s3_view_privacy.reader_unrelated_department_visible') = 'false',
    'Catalog access follows only history rows visible to this User.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000036","email":"s3-view-privacy-history-delete@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT set_config(
    's3_view_privacy.delete_only_deleted_history_visible',
    EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = '00001' AND jobcode = 'TST2' AND effdate = '2011-01-01'
    )::text,
    true
);
RESET ROLE;
SELECT pg_temp.check(
    18,
    'delete_job_history without view_job_history cannot read deleted history',
    current_setting('s3_view_privacy.delete_only_deleted_history_visible') = 'false'
    AND current_setting('s3_view_privacy.history_delete_right') = 'true'
    AND current_setting('s3_view_privacy.history_delete_view_right') = 'false',
    'Delete permission remains mutation-only and does not imply Job History or salary read permission.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000037","email":"s3-view-privacy-history-view-delete@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT set_config(
    's3_view_privacy.view_delete_deleted_history_visible',
    EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = '00001' AND jobcode = 'TST2' AND effdate = '2011-01-01'
    )::text,
    true
);
SELECT set_config('s3_view_privacy.view_delete_view_right', app_private.has_right('view_job_history')::text, true);
SELECT set_config('s3_view_privacy.view_delete_delete_right', app_private.has_right('delete_job_history')::text, true);
SELECT set_config(
    's3_view_privacy.view_delete_deleted_current_visible',
    EXISTS (
        SELECT 1 FROM public.employee_current_job
        WHERE empno = '00001' AND jobcode = 'TST2' AND effdate = '2011-01-01'
    )::text,
    true
);
RESET ROLE;
SELECT pg_temp.check(
    19,
    'User with view and delete rights still cannot read deleted history',
    current_setting('s3_view_privacy.view_delete_deleted_history_visible') = 'false'
    AND current_setting('s3_view_privacy.view_delete_view_right') = 'true'
    AND current_setting('s3_view_privacy.view_delete_delete_right') = 'true',
    'User role visibility remains Active-only; delete_job_history never expands read scope.'
);
SELECT pg_temp.check(
    20,
    'employee_current_job continues to exclude deleted history',
    current_setting('s3_view_privacy.view_delete_deleted_current_visible') = 'false',
    'The current-job view must exclude deleted history even for a delete-right holder.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000038","email":"s3-view-privacy-history-admin@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT set_config('s3_view_privacy.admin_view_right', app_private.has_right('view_job_history')::text, true);
SELECT set_config('s3_view_privacy.admin_delete_right', app_private.has_right('delete_job_history')::text, true);
SELECT set_config('s3_view_privacy.admin_role', app_private.current_role_code(), true);
SELECT set_config(
    's3_view_privacy.admin_deleted_history_visible',
    EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = '00001' AND jobcode = 'TST2' AND salary = 22222.22
    )::text,
    true
);
SELECT set_config(
    's3_view_privacy.admin_deleted_history_labels_visible',
    EXISTS (
        SELECT 1
        FROM public.jobhistory AS history
        JOIN public.job AS job USING (jobcode)
        JOIN public.department AS department USING (deptcode)
        WHERE history.empno = '00001'
          AND history.jobcode = 'TST2'
          AND job.jobdesc = 'Retained Job'
          AND department.deptname = 'Retained Dept'
    )::text,
    true
);
SELECT set_config(
    's3_view_privacy.admin_unrelated_catalog_visible',
    (EXISTS (SELECT 1 FROM public.job WHERE jobcode = 'TST1')
     OR EXISTS (SELECT 1 FROM public.department WHERE deptcode = 'TST'))::text,
    true
);
SELECT set_config(
    's3_view_privacy.admin_current_view_deleted_visible',
    EXISTS (
        SELECT 1 FROM public.employee_current_job
        WHERE empno = '00001' AND jobcode = 'TST2' AND effdate = '2011-01-01'
    )::text,
    true
);
RESET ROLE;
SELECT pg_temp.check(
    26,
    'Admin with view_job_history reads deleted rows without delete_job_history',
    current_setting('s3_view_privacy.admin_role') = 'admin'
    AND current_setting('s3_view_privacy.admin_view_right') = 'true'
    AND current_setting('s3_view_privacy.admin_delete_right') = 'false'
    AND current_setting('s3_view_privacy.admin_deleted_history_visible') = 'true',
    'Admin archive visibility depends on view_job_history, not delete_job_history.'
);
SELECT pg_temp.check(
    27,
    'Admin resolves only catalog rows referenced by visible history',
    current_setting('s3_view_privacy.admin_deleted_history_labels_visible') = 'true'
    AND current_setting('s3_view_privacy.admin_unrelated_catalog_visible') = 'false',
    'The deleted history labels are visible; unrelated job and department rows stay hidden.'
);
SELECT pg_temp.check(
    28,
    'employee_current_job remains active-only for Admin',
    current_setting('s3_view_privacy.admin_current_view_deleted_visible') = 'false',
    'The current-job view excludes deleted history even when the base history report may show it.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000039","email":"s3-view-privacy-admin-no-history@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT set_config('s3_view_privacy.admin_no_view_role', app_private.current_role_code(), true);
SELECT set_config('s3_view_privacy.admin_no_view_right', app_private.has_right('view_job_history')::text, true);
SELECT set_config(
    's3_view_privacy.admin_no_view_active_visible',
    EXISTS (SELECT 1 FROM public.jobhistory WHERE empno = '00001' AND salary = 123456.78)::text,
    true
);
SELECT set_config(
    's3_view_privacy.admin_no_view_deleted_visible',
    EXISTS (SELECT 1 FROM public.jobhistory WHERE empno = '00001' AND jobcode = 'TST2')::text,
    true
);
SELECT set_config(
    's3_view_privacy.admin_no_view_current_visible',
    EXISTS (SELECT 1 FROM public.employee_current_job WHERE empno = '00001')::text,
    true
);
RESET ROLE;
SELECT pg_temp.check(
    29,
    'Admin without view_job_history cannot read any Job History or salary',
    current_setting('s3_view_privacy.admin_no_view_role') = 'admin'
    AND current_setting('s3_view_privacy.admin_no_view_right') = 'false'
    AND current_setting('s3_view_privacy.admin_no_view_active_visible') = 'false'
    AND current_setting('s3_view_privacy.admin_no_view_deleted_visible') = 'false'
    AND current_setting('s3_view_privacy.admin_no_view_current_visible') = 'false',
    'Admin status and unrelated HR rights do not replace view_job_history.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000040","email":"s3-view-privacy-history-superadmin@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT set_config('s3_view_privacy.super_view_right', app_private.has_right('view_job_history')::text, true);
SELECT set_config('s3_view_privacy.super_delete_right', app_private.has_right('delete_job_history')::text, true);
SELECT set_config('s3_view_privacy.super_role', app_private.current_role_code(), true);
SELECT set_config(
    's3_view_privacy.super_deleted_history_visible',
    EXISTS (SELECT 1 FROM public.jobhistory WHERE empno = '00001' AND jobcode = 'TST2' AND salary = 22222.22)::text,
    true
);
SELECT set_config(
    's3_view_privacy.super_deleted_labels_visible',
    EXISTS (
        SELECT 1
        FROM public.jobhistory AS history
        JOIN public.job AS job USING (jobcode)
        JOIN public.department AS department USING (deptcode)
        WHERE history.empno = '00001'
          AND history.jobcode = 'TST2'
          AND job.jobdesc = 'Retained Job'
          AND department.deptname = 'Retained Dept'
    )::text,
    true
);
SELECT set_config(
    's3_view_privacy.super_unrelated_catalog_visible',
    (EXISTS (SELECT 1 FROM public.job WHERE jobcode = 'TST1')
     OR EXISTS (SELECT 1 FROM public.department WHERE deptcode = 'TST'))::text,
    true
);
RESET ROLE;
SELECT pg_temp.check(
    30,
    'Superadmin with view_job_history reads deleted rows without delete_job_history',
    current_setting('s3_view_privacy.super_role') = 'superadmin'
    AND current_setting('s3_view_privacy.super_view_right') = 'true'
    AND current_setting('s3_view_privacy.super_delete_right') = 'false'
    AND current_setting('s3_view_privacy.super_deleted_history_visible') = 'true',
    'Superadmin archive visibility depends on view_job_history, not delete_job_history.'
);
SELECT pg_temp.check(
    31,
    'Superadmin resolves only catalog rows referenced by visible history',
    current_setting('s3_view_privacy.super_deleted_labels_visible') = 'true'
    AND current_setting('s3_view_privacy.super_unrelated_catalog_visible') = 'false',
    'The deleted history labels are visible; unrelated job and department rows stay hidden.'
);

-- Exercise actual DML as authenticated callers. The fixture rows themselves are
-- inserted by the disposable database owner; every action under test runs as
-- authenticated with the caller's JWT claims and rights.
SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000033","email":"s3-view-privacy-fixture@hope.example","role":"authenticated"}';
INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode, is_deleted)
VALUES
    ('TDB08', 'TST2', (now() AT TIME ZONE 'Asia/Manila')::date - 10, 30000.00, 'DTH', false),
    ('TDB08', 'TST2', (now() AT TIME ZONE 'Asia/Manila')::date - 15, 33000.00, 'DTH', false),
    ('TDB08', 'TST2', (now() AT TIME ZONE 'Asia/Manila')::date - 20, 34000.00, 'DTH', false),
    ('TDB08', 'TST2', (now() AT TIME ZONE 'Asia/Manila')::date - 5, 31000.00, 'DTH', true),
    ('TDB08', 'TST2', (now() AT TIME ZONE 'Asia/Manila')::date - 25, 35000.00, 'DTH', true);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000034","email":"s3-view-privacy-history-add@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'authorized_add',
    $sql$INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
       VALUES ('TDB08', 'TST2', (now() AT TIME ZONE 'Asia/Manila')::date - 7, 32000.00, 'DTH')$sql$
);
RESET ROLE;
SELECT pg_temp.check(
    32,
    'add_job_history-only caller can add a history row',
    current_setting('s3_view_privacy.authorized_add_rows') = '1'
    AND current_setting('s3_view_privacy.authorized_add_sqlstate') = ''
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 7
          AND salary = 32000.00 AND NOT is_deleted
    ),
    format('rows=%s SQLSTATE=%s error=%s',
        current_setting('s3_view_privacy.authorized_add_rows'),
        current_setting('s3_view_privacy.authorized_add_sqlstate'),
        current_setting('s3_view_privacy.authorized_add_message'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000032","email":"s3-view-privacy-read@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'unauthorized_add',
    $sql$INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
       VALUES ('TDB08', 'TST2', (now() AT TIME ZONE 'Asia/Manila')::date - 6, 33000.00, 'DTH')$sql$
);
RESET ROLE;
SELECT pg_temp.check(
    33,
    'view-only caller cannot add a history row',
    current_setting('s3_view_privacy.unauthorized_add_sqlstate') = '42501'
    AND NOT EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 6
    ),
    format('SQLSTATE=%s error=%s',
        current_setting('s3_view_privacy.unauthorized_add_sqlstate'),
        current_setting('s3_view_privacy.unauthorized_add_message'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000035","email":"s3-view-privacy-history-edit@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'edit_only_update',
    $sql$UPDATE public.jobhistory SET salary = 30100.00
       WHERE empno = 'TDB08' AND jobcode = 'TST2'
         AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 10$sql$
);
RESET ROLE;
SELECT pg_temp.check(
    34,
    'direct UPDATE cannot see rows hidden by the history read policy',
    current_setting('s3_view_privacy.edit_only_update_rows') = '0'
    AND current_setting('s3_view_privacy.edit_only_update_sqlstate') = ''
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 10
          AND salary = 30000.00 AND NOT is_deleted
    ),
    format('rows=%s SQLSTATE=%s error=%s',
        current_setting('s3_view_privacy.edit_only_update_rows'),
        current_setting('s3_view_privacy.edit_only_update_sqlstate'),
        current_setting('s3_view_privacy.edit_only_update_message'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000032","email":"s3-view-privacy-read@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'view_only_update',
    $sql$UPDATE public.jobhistory SET salary = 30200.00
       WHERE empno = 'TDB08' AND jobcode = 'TST2'
         AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 10$sql$
);
SELECT pg_temp.capture_hr_mutation(
    'view_only_rpc_update',
    $sql$SELECT public.update_job_history_salary(
       'TDB08', 'TST2', (now() AT TIME ZONE 'Asia/Manila')::date - 10, 30200.00)$sql$
);
RESET ROLE;
SELECT pg_temp.check(
    35,
    'view_job_history-only caller cannot edit salary',
    current_setting('s3_view_privacy.view_only_update_rows') = '0'
    AND current_setting('s3_view_privacy.view_only_update_sqlstate') = ''
    AND current_setting('s3_view_privacy.view_only_rpc_update_sqlstate') = '42501'
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 10
          AND salary = 30000.00 AND NOT is_deleted
    ),
    format('rows=%s SQLSTATE=%s error=%s',
        current_setting('s3_view_privacy.view_only_update_rows'),
        current_setting('s3_view_privacy.view_only_update_sqlstate'),
        current_setting('s3_view_privacy.view_only_update_message'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000035","email":"s3-view-privacy-history-edit@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT set_config('app.username', 'spoofed-hr-actor', true);
SELECT pg_temp.capture_hr_mutation(
    'edit_only_rpc_update',
    $sql$SELECT public.update_job_history_salary(
       'TDB08', 'TST2', (now() AT TIME ZONE 'Asia/Manila')::date - 15, 33100.00)$sql$
);
SELECT set_config(
    's3_view_privacy.edit_only_rpc_row_visible',
    EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 15
    )::text,
    true
);
RESET ROLE;
SELECT pg_temp.check(
    46,
    'edit-only caller can change salary through the authenticated RPC without reading the row',
    current_setting('s3_view_privacy.edit_only_rpc_update_rows') = '1'
    AND current_setting('s3_view_privacy.edit_only_rpc_update_sqlstate') = ''
    AND current_setting('s3_view_privacy.edit_only_rpc_row_visible') = 'false'
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 15
          AND salary = 33100.00 AND NOT is_deleted
          AND stamp LIKE 'EDIT ' || left('s3-view-privacy-history-edit@hope.example', 50) || ' %'
    ),
    format('rows=%s SQLSTATE=%s error=%s visible=%s',
        current_setting('s3_view_privacy.edit_only_rpc_update_rows'),
        current_setting('s3_view_privacy.edit_only_rpc_update_sqlstate'),
        current_setting('s3_view_privacy.edit_only_rpc_update_message'),
        current_setting('s3_view_privacy.edit_only_rpc_row_visible'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000035","email":"s3-view-privacy-history-edit@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'edit_only_delete_rpc',
    $sql$SELECT public.set_job_history_deleted(
       'TDB08', 'TST2', (now() AT TIME ZONE 'Asia/Manila')::date - 10, true)$sql$
);
RESET ROLE;
SELECT pg_temp.check(
    49,
    'edit-only caller cannot invoke delete or restore mutation',
    current_setting('s3_view_privacy.edit_only_delete_rpc_sqlstate') = '42501'
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 10
          AND salary = 30000.00 AND NOT is_deleted
    ),
    format('SQLSTATE=%s error=%s',
        current_setting('s3_view_privacy.edit_only_delete_rpc_sqlstate'),
        current_setting('s3_view_privacy.edit_only_delete_rpc_message'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000041","email":"s3-view-privacy-history-edit-authorized@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'authorized_edit',
    $sql$UPDATE public.jobhistory SET salary = 30300.00
       WHERE empno = 'TDB08' AND jobcode = 'TST2'
         AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 10$sql$
);
RESET ROLE;
SELECT pg_temp.check(
    36,
    'view and edit rights allow a salary edit',
    current_setting('s3_view_privacy.authorized_edit_rows') = '1'
    AND current_setting('s3_view_privacy.authorized_edit_sqlstate') = ''
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 10
          AND salary = 30300.00 AND NOT is_deleted
    ),
    format('rows=%s SQLSTATE=%s error=%s',
        current_setting('s3_view_privacy.authorized_edit_rows'),
        current_setting('s3_view_privacy.authorized_edit_sqlstate'),
        current_setting('s3_view_privacy.authorized_edit_message'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000036","email":"s3-view-privacy-history-delete@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'delete_only_soft_delete',
    $sql$UPDATE public.jobhistory SET is_deleted = true
       WHERE empno = 'TDB08' AND jobcode = 'TST2'
         AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 10$sql$
);
RESET ROLE;
SELECT pg_temp.check(
    37,
    'direct soft-delete cannot see rows hidden by the history read policy',
    current_setting('s3_view_privacy.delete_only_soft_delete_rows') = '0'
    AND current_setting('s3_view_privacy.delete_only_soft_delete_sqlstate') = ''
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 10
          AND NOT is_deleted
    ),
    format('rows=%s SQLSTATE=%s error=%s',
        current_setting('s3_view_privacy.delete_only_soft_delete_rows'),
        current_setting('s3_view_privacy.delete_only_soft_delete_sqlstate'),
        current_setting('s3_view_privacy.delete_only_soft_delete_message'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000036","email":"s3-view-privacy-history-delete@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'delete_only_rpc_soft_delete',
    $sql$SELECT public.set_job_history_deleted(
       'TDB08', 'TST2', (now() AT TIME ZONE 'Asia/Manila')::date - 20, true)$sql$
);
SELECT set_config(
    's3_view_privacy.delete_only_rpc_row_visible',
    EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 20
    )::text,
    true
);
RESET ROLE;
SELECT pg_temp.check(
    47,
    'delete-only caller can soft-delete a hidden row through the RPC',
    current_setting('s3_view_privacy.delete_only_rpc_soft_delete_rows') = '1'
    AND current_setting('s3_view_privacy.delete_only_rpc_soft_delete_sqlstate') = ''
    AND current_setting('s3_view_privacy.delete_only_rpc_row_visible') = 'false'
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 20
          AND is_deleted
    ),
    format('rows=%s SQLSTATE=%s error=%s visible=%s',
        current_setting('s3_view_privacy.delete_only_rpc_soft_delete_rows'),
        current_setting('s3_view_privacy.delete_only_rpc_soft_delete_sqlstate'),
        current_setting('s3_view_privacy.delete_only_rpc_soft_delete_message'),
        current_setting('s3_view_privacy.delete_only_rpc_row_visible'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000032","email":"s3-view-privacy-read@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'view_only_soft_delete',
    $sql$UPDATE public.jobhistory SET is_deleted = true
       WHERE empno = 'TDB08' AND jobcode = 'TST2'
         AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 10$sql$
);
RESET ROLE;
SELECT pg_temp.check(
    38,
    'view_job_history-only caller cannot soft-delete history',
    current_setting('s3_view_privacy.view_only_soft_delete_rows') = '0'
    AND current_setting('s3_view_privacy.view_only_soft_delete_sqlstate') = ''
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 10
          AND NOT is_deleted
    ),
    format('rows=%s SQLSTATE=%s error=%s',
        current_setting('s3_view_privacy.view_only_soft_delete_rows'),
        current_setting('s3_view_privacy.view_only_soft_delete_sqlstate'),
        current_setting('s3_view_privacy.view_only_soft_delete_message'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000042","email":"s3-view-privacy-history-admin-delete@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'authorized_soft_delete',
    $sql$UPDATE public.jobhistory SET is_deleted = true
       WHERE empno = 'TDB08' AND jobcode = 'TST2'
         AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 10$sql$
);
RESET ROLE;
SELECT pg_temp.check(
    39,
    'view and delete rights allow soft deletion',
    current_setting('s3_view_privacy.authorized_soft_delete_rows') = '1'
    AND current_setting('s3_view_privacy.authorized_soft_delete_sqlstate') = ''
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 10
          AND is_deleted
    ),
    format('rows=%s SQLSTATE=%s error=%s',
        current_setting('s3_view_privacy.authorized_soft_delete_rows'),
        current_setting('s3_view_privacy.authorized_soft_delete_sqlstate'),
        current_setting('s3_view_privacy.authorized_soft_delete_message'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000036","email":"s3-view-privacy-history-delete@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'delete_only_restore',
    $sql$UPDATE public.jobhistory SET is_deleted = false
       WHERE empno = 'TDB08' AND jobcode = 'TST2'
         AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 5$sql$
);
RESET ROLE;
SELECT pg_temp.check(
    40,
    'direct restore cannot see rows hidden by the history read policy',
    current_setting('s3_view_privacy.delete_only_restore_rows') = '0'
    AND current_setting('s3_view_privacy.delete_only_restore_sqlstate') = ''
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 5
          AND is_deleted
    ),
    format('rows=%s SQLSTATE=%s error=%s',
        current_setting('s3_view_privacy.delete_only_restore_rows'),
        current_setting('s3_view_privacy.delete_only_restore_sqlstate'),
        current_setting('s3_view_privacy.delete_only_restore_message'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000036","email":"s3-view-privacy-history-delete@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'delete_only_rpc_restore',
    $sql$SELECT public.set_job_history_deleted(
       'TDB08', 'TST2', (now() AT TIME ZONE 'Asia/Manila')::date - 25, false)$sql$
);
SELECT set_config(
    's3_view_privacy.delete_only_rpc_restored_row_visible',
    EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 25
    )::text,
    true
);
RESET ROLE;
SELECT pg_temp.check(
    48,
    'delete-only caller can restore a hidden row through the RPC',
    current_setting('s3_view_privacy.delete_only_rpc_restore_rows') = '1'
    AND current_setting('s3_view_privacy.delete_only_rpc_restore_sqlstate') = ''
    AND current_setting('s3_view_privacy.delete_only_rpc_restored_row_visible') = 'false'
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 25
          AND NOT is_deleted
    ),
    format('rows=%s SQLSTATE=%s error=%s visible=%s',
        current_setting('s3_view_privacy.delete_only_rpc_restore_rows'),
        current_setting('s3_view_privacy.delete_only_rpc_restore_sqlstate'),
        current_setting('s3_view_privacy.delete_only_rpc_restore_message'),
        current_setting('s3_view_privacy.delete_only_rpc_restored_row_visible'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000036","email":"s3-view-privacy-history-delete@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'delete_only_edit_rpc',
    $sql$SELECT public.update_job_history_salary(
       'TDB08', 'TST2', (now() AT TIME ZONE 'Asia/Manila')::date - 15, 33200.00)$sql$
);
RESET ROLE;
SELECT pg_temp.check(
    50,
    'delete-only caller cannot edit salary through the RPC',
    current_setting('s3_view_privacy.delete_only_edit_rpc_sqlstate') = '42501'
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 15
          AND salary = 33100.00 AND NOT is_deleted
    ),
    format('SQLSTATE=%s error=%s',
        current_setting('s3_view_privacy.delete_only_edit_rpc_sqlstate'),
        current_setting('s3_view_privacy.delete_only_edit_rpc_message'))
);

SET LOCAL request.jwt.claim.sub = '';
SET LOCAL request.jwt.claims = '{"role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'rpc_without_auth_uid',
    $sql$SELECT public.update_job_history_salary(
       'TDB08', 'TST2', (now() AT TIME ZONE 'Asia/Manila')::date - 15, 33101.00)$sql$
);
RESET ROLE;
SELECT pg_temp.check(
    56,
    'write RPC rejects an authenticated database role without auth.uid()',
    current_setting('s3_view_privacy.rpc_without_auth_uid_sqlstate') = '42501'
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 15
          AND salary = 33100.00 AND NOT is_deleted
    ),
    format('SQLSTATE=%s error=%s',
        current_setting('s3_view_privacy.rpc_without_auth_uid_sqlstate'),
        current_setting('s3_view_privacy.rpc_without_auth_uid_message'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000041","email":"s3-view-privacy-history-edit-authorized@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'edit_rpc_negative_salary_missing_key',
    $sql$SELECT public.update_job_history_salary(
       'NOPE', 'NOPE', (now() AT TIME ZONE 'Asia/Manila')::date, -1.00)$sql$
);
RESET ROLE;
SELECT pg_temp.check(
    55,
    'invalid salary is rejected before looking up a hidden or missing key',
    current_setting('s3_view_privacy.edit_rpc_negative_salary_missing_key_sqlstate') = '23514',
    format('SQLSTATE=%s error=%s',
        current_setting('s3_view_privacy.edit_rpc_negative_salary_missing_key_sqlstate'),
        current_setting('s3_view_privacy.edit_rpc_negative_salary_missing_key_message'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000041","email":"s3-view-privacy-history-edit-authorized@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'edit_rpc_oversized_salary',
    $sql$SELECT public.update_job_history_salary(
       'NOPE', 'NOPE', (now() AT TIME ZONE 'Asia/Manila')::date, 100000000.00)$sql$
);
RESET ROLE;
SELECT pg_temp.check(
    57,
    'salary precision is validated before looking up a hidden or missing key',
    current_setting('s3_view_privacy.edit_rpc_oversized_salary_sqlstate') = '22003',
    format('SQLSTATE=%s error=%s',
        current_setting('s3_view_privacy.edit_rpc_oversized_salary_sqlstate'),
        current_setting('s3_view_privacy.edit_rpc_oversized_salary_message'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000036","email":"s3-view-privacy-history-delete@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'delete_rpc_null_state',
    $sql$SELECT public.set_job_history_deleted(
       'NOPE', 'NOPE', (now() AT TIME ZONE 'Asia/Manila')::date, NULL)$sql$
);
RESET ROLE;
SELECT pg_temp.check(
    58,
    'delete and restore RPC rejects a NULL target state',
    current_setting('s3_view_privacy.delete_rpc_null_state_sqlstate') = '22004',
    format('SQLSTATE=%s error=%s',
        current_setting('s3_view_privacy.delete_rpc_null_state_sqlstate'),
        current_setting('s3_view_privacy.delete_rpc_null_state_message'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000038","email":"s3-view-privacy-history-admin@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'view_only_restore',
    $sql$UPDATE public.jobhistory SET is_deleted = false
       WHERE empno = 'TDB08' AND jobcode = 'TST2'
         AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 5$sql$
);
RESET ROLE;
SELECT pg_temp.check(
    41,
    'view-only Admin cannot restore deleted history',
    (
        (current_setting('s3_view_privacy.view_only_restore_rows') = '0'
         AND current_setting('s3_view_privacy.view_only_restore_sqlstate') = '')
        OR
        (current_setting('s3_view_privacy.view_only_restore_sqlstate') = '42501'
         AND current_setting('s3_view_privacy.view_only_restore_message') = 'You do not have permission to delete or restore this record.')
    )
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 5
          AND is_deleted
    ),
    format('rows=%s SQLSTATE=%s error=%s',
        current_setting('s3_view_privacy.view_only_restore_rows'),
        current_setting('s3_view_privacy.view_only_restore_sqlstate'),
        current_setting('s3_view_privacy.view_only_restore_message'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000042","email":"s3-view-privacy-history-admin-delete@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'authorized_restore',
    $sql$UPDATE public.jobhistory SET is_deleted = false
       WHERE empno = 'TDB08' AND jobcode = 'TST2'
         AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 5$sql$
);
RESET ROLE;
SELECT pg_temp.check(
    42,
    'view and delete rights allow restoring a soft-deleted row',
    current_setting('s3_view_privacy.authorized_restore_rows') = '1'
    AND current_setting('s3_view_privacy.authorized_restore_sqlstate') = ''
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 5
          AND NOT is_deleted
    ),
    format('rows=%s SQLSTATE=%s error=%s',
        current_setting('s3_view_privacy.authorized_restore_rows'),
        current_setting('s3_view_privacy.authorized_restore_sqlstate'),
        current_setting('s3_view_privacy.authorized_restore_message'))
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000034","email":"s3-view-privacy-history-add@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT set_config(
    's3_view_privacy.write_only_created_row_visible',
    EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 7
    )::text,
    true
);
RESET ROLE;
SELECT pg_temp.check(
    43,
    'add-only caller cannot read the row it created',
    current_setting('s3_view_privacy.write_only_created_row_visible') = 'false',
    'A write right does not grant history or salary read access.'
);
SELECT pg_temp.check(
    44,
    'authenticated can mutate jobhistory but has no audit-log table or column write grants',
    has_table_privilege('authenticated', 'public.jobhistory', 'INSERT')
    AND has_table_privilege('authenticated', 'public.jobhistory', 'UPDATE')
    AND NOT has_table_privilege('authenticated', 'public.audit_log', 'INSERT')
    AND NOT has_table_privilege('authenticated', 'public.audit_log', 'UPDATE')
    AND NOT has_table_privilege('authenticated', 'public.audit_log', 'DELETE')
    AND NOT has_table_privilege('authenticated', 'public.audit_log', 'TRUNCATE')
    AND NOT has_any_column_privilege('authenticated', 'public.audit_log', 'INSERT')
    AND NOT has_any_column_privilege('authenticated', 'public.audit_log', 'UPDATE')
    AND NOT has_any_column_privilege('anon', 'public.audit_log', 'INSERT')
    AND NOT has_any_column_privilege('anon', 'public.audit_log', 'UPDATE')
    AND NOT has_any_column_privilege('service_role', 'public.audit_log', 'INSERT')
    AND NOT has_any_column_privilege('service_role', 'public.audit_log', 'UPDATE'),
    'Audit writes are performed by the trusted trigger; API roles have no table or column write grants.'
);

SELECT pg_temp.check(
    51,
    'write-only RPCs emit no row or salary payload and are executable only by authenticated',
    (
        SELECT count(*) = 2
        FROM pg_catalog.pg_proc AS procedure
        WHERE procedure.oid IN (
            to_regprocedure('public.update_job_history_salary(character varying,character varying,date,numeric)'),
            to_regprocedure('public.set_job_history_deleted(character varying,character varying,date,boolean)')
        )
          AND procedure.prosecdef
          AND procedure.prorettype = 'pg_catalog.void'::regtype
          AND procedure.proconfig @> ARRAY['search_path=""']
          AND EXISTS (
              SELECT 1 FROM pg_catalog.pg_roles AS owner
              WHERE owner.oid = procedure.proowner
                AND (owner.rolsuper OR owner.rolbypassrls)
          )
    )
    AND has_function_privilege(
        'authenticated',
        to_regprocedure('public.update_job_history_salary(character varying,character varying,date,numeric)'),
        'EXECUTE')
    AND has_function_privilege(
        'authenticated',
        to_regprocedure('public.set_job_history_deleted(character varying,character varying,date,boolean)'),
        'EXECUTE')
    AND NOT has_function_privilege(
        'anon',
        to_regprocedure('public.update_job_history_salary(character varying,character varying,date,numeric)'),
        'EXECUTE')
    AND NOT has_function_privilege(
        'service_role',
        to_regprocedure('public.update_job_history_salary(character varying,character varying,date,numeric)'),
        'EXECUTE')
    AND NOT has_function_privilege(
        'anon',
        to_regprocedure('public.set_job_history_deleted(character varying,character varying,date,boolean)'),
        'EXECUTE')
    AND NOT has_function_privilege(
        'service_role',
        to_regprocedure('public.set_job_history_deleted(character varying,character varying,date,boolean)'),
        'EXECUTE'),
    'Function ownership, pinned paths, void results, and EXECUTE ACLs constrain the RLS bypass.'
);

SELECT pg_temp.check(
    52,
    'jobhistory uses the enabled trusted audit and HR action triggers',
    EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc AS audit_function
        JOIN pg_catalog.pg_roles AS owner ON owner.oid = audit_function.proowner
        WHERE audit_function.oid = 'app_private.trg_audit_log()'::regprocedure
          AND audit_function.prosecdef
          AND audit_function.proconfig @> ARRAY['search_path=pg_catalog']
          AND (owner.rolsuper OR owner.rolbypassrls)
          AND pg_catalog.has_table_privilege(audit_function.proowner, 'public.audit_log', 'INSERT')
    )
    AND EXISTS (
        SELECT 1 FROM pg_catalog.pg_trigger AS trigger_row
        WHERE trigger_row.tgrelid = 'public.jobhistory'::regclass
          AND trigger_row.tgname = 'jobhistory_aiu_audit'
          AND NOT trigger_row.tgisinternal
          AND trigger_row.tgenabled IN ('O', 'A')
          AND trigger_row.tgfoid = 'app_private.trg_audit_log()'::regprocedure
    )
    AND EXISTS (
        SELECT 1 FROM pg_catalog.pg_trigger AS trigger_row
        WHERE trigger_row.tgrelid = 'public.jobhistory'::regclass
          AND trigger_row.tgname = 'jobhistory_hr_guard'
          AND NOT trigger_row.tgisinternal
          AND trigger_row.tgenabled IN ('O', 'A')
          AND trigger_row.tgfoid = 'app_private.guard_hr_action()'::regprocedure
    )
    AND EXISTS (
        SELECT 1 FROM pg_catalog.pg_trigger AS trigger_row
        WHERE trigger_row.tgrelid = 'public.jobhistory'::regclass
          AND trigger_row.tgname = 'jobhistory_biu_stamp'
          AND NOT trigger_row.tgisinternal
          AND trigger_row.tgenabled IN ('O', 'A')
          AND trigger_row.tgfoid = 'public.trg_set_stamp()'::regprocedure
    )
    AND EXISTS (
        SELECT 1 FROM pg_catalog.pg_proc AS stamp_function
        WHERE stamp_function.oid = 'public.trg_set_stamp()'::regprocedure
          AND NOT stamp_function.prosecdef
          AND stamp_function.proconfig @> ARRAY['search_path=""']
    )
    AND EXISTS (
        SELECT 1 FROM pg_catalog.pg_proc AS audit_stamp_function
        WHERE audit_stamp_function.oid = 'public.audit_stamp(text)'::regprocedure
          AND audit_stamp_function.proconfig @> ARRAY['search_path=""']
    ),
    'A disabled or replica-only audit/action/stamp trigger cannot be treated as a working prerequisite.'
);

SELECT pg_temp.check(
    53,
    'audited add and write-only mutations record the authenticated JWT actor',
    EXISTS (
        SELECT 1 FROM public.audit_log
        WHERE table_name = 'jobhistory'
          AND action = 'ADD'
          AND record_key = 'TDB08|TST2|' || ((now() AT TIME ZONE 'Asia/Manila')::date - 7)::text
          AND action_by = left('s3-view-privacy-history-add@hope.example', 50)
    )
    AND EXISTS (
        SELECT 1 FROM public.audit_log
        WHERE table_name = 'jobhistory'
          AND action = 'EDIT'
          AND record_key = 'TDB08|TST2|' || ((now() AT TIME ZONE 'Asia/Manila')::date - 15)::text
          AND action_by = left('s3-view-privacy-history-edit@hope.example', 50)
    )
    AND EXISTS (
        SELECT 1 FROM public.audit_log
        WHERE table_name = 'jobhistory'
          AND action = 'DELETE'
          AND record_key = 'TDB08|TST2|' || ((now() AT TIME ZONE 'Asia/Manila')::date - 20)::text
          AND action_by = left('s3-view-privacy-history-delete@hope.example', 50)
    )
    AND EXISTS (
        SELECT 1 FROM public.audit_log
        WHERE table_name = 'jobhistory'
          AND action = 'RESTORE'
          AND record_key = 'TDB08|TST2|' || ((now() AT TIME ZONE 'Asia/Manila')::date - 25)::text
          AND action_by = left('s3-view-privacy-history-delete@hope.example', 50)
    )
    AND NOT EXISTS (
        SELECT 1 FROM public.audit_log
        WHERE table_name = 'jobhistory'
          AND record_key = 'TDB08|TST2|' || ((now() AT TIME ZONE 'Asia/Manila')::date - 15)::text
          AND action = 'EDIT'
          AND action_by = 'spoofed-hr-actor'
    ),
    'The definer audit trigger must use verified request claims, not the caller-set app.username GUC.'
);

SELECT set_config(
    's3_view_privacy.audit_edit_count_before',
    (
        SELECT count(*)::text FROM public.audit_log
        WHERE table_name = 'jobhistory'
          AND action = 'EDIT'
          AND record_key = 'TDB08|TST2|' || ((now() AT TIME ZONE 'Asia/Manila')::date - 15)::text
          AND action_by = left('s3-view-privacy-history-edit@hope.example', 50)
    ),
    true
);
CREATE OR REPLACE FUNCTION public.s3_db08_reject_jobhistory_edit_audit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF NEW.table_name = 'jobhistory'
       AND NEW.action = 'EDIT'
       AND NEW.record_key = 'TDB08|TST2|' || ((now() AT TIME ZONE 'Asia/Manila')::date - 15)::text THEN
        RAISE EXCEPTION 'Injected audit failure for atomicity test.' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER s3_db08_reject_jobhistory_edit_audit
    BEFORE INSERT ON public.audit_log
    FOR EACH ROW EXECUTE FUNCTION public.s3_db08_reject_jobhistory_edit_audit();
SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000035","email":"s3-view-privacy-history-edit@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.capture_hr_mutation(
    'audit_atomic_edit',
    $sql$SELECT public.update_job_history_salary(
       'TDB08', 'TST2', (now() AT TIME ZONE 'Asia/Manila')::date - 15, 33200.00)$sql$
);
RESET ROLE;
DROP TRIGGER s3_db08_reject_jobhistory_edit_audit ON public.audit_log;
DROP FUNCTION public.s3_db08_reject_jobhistory_edit_audit();
SELECT pg_temp.check(
    54,
    'failed audit insert rolls back the salary mutation atomically',
    current_setting('s3_view_privacy.audit_atomic_edit_sqlstate') = 'P0001'
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'TDB08' AND jobcode = 'TST2'
          AND effdate = (now() AT TIME ZONE 'Asia/Manila')::date - 15
          AND salary = 33100.00 AND NOT is_deleted
    )
    AND current_setting('s3_view_privacy.audit_edit_count_before') = (
        SELECT count(*)::text FROM public.audit_log
        WHERE table_name = 'jobhistory'
          AND action = 'EDIT'
          AND record_key = 'TDB08|TST2|' || ((now() AT TIME ZONE 'Asia/Manila')::date - 15)::text
          AND action_by = left('s3-view-privacy-history-edit@hope.example', 50)
    ),
    format('SQLSTATE=%s salary unchanged; audit count before=%s after=%s',
        current_setting('s3_view_privacy.audit_atomic_edit_sqlstate'),
        current_setting('s3_view_privacy.audit_edit_count_before'),
        (SELECT count(*)::text FROM public.audit_log
         WHERE table_name = 'jobhistory'
           AND action = 'EDIT'
           AND record_key = 'TDB08|TST2|' || ((now() AT TIME ZONE 'Asia/Manila')::date - 15)::text
           AND action_by = left('s3-view-privacy-history-edit@hope.example', 50)))
);

SELECT pg_temp.check(
    25,
    'Job History add and update policies remain mutation-right gated',
    EXISTS (
        SELECT 1 FROM pg_catalog.pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'jobhistory'
          AND policyname = 'jobhistory_add'
          AND with_check ILIKE '%add_job_history%'
    )
    AND EXISTS (
        SELECT 1 FROM pg_catalog.pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'jobhistory'
          AND policyname = 'jobhistory_update'
          AND qual ILIKE '%edit_job_history%'
          AND qual ILIKE '%delete_job_history%'
          AND with_check ILIKE '%edit_job_history%'
          AND with_check ILIKE '%delete_job_history%'
    ),
    'This read-policy migration must not alter the independent add/edit/delete policy gates.'
);

SELECT id, name, ok, detail
FROM pg_temp._s3_employee_current_job_results
ORDER BY id;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_temp._s3_employee_current_job_results
        WHERE NOT ok
    ) THEN
        RAISE EXCEPTION 'employee_current_job view privacy regression test failed.';
    END IF;
END
$$;

ROLLBACK;
