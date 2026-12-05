-- Issue #97: Job History/salary visibility and independent action rights.
-- Run after the Sprint 3 HR access and Job History privacy migrations on a
-- disposable, non-production database. The transaction rolls back all fixtures.

BEGIN;

CREATE TEMP TABLE pg_temp._s3_tst04_results (
    id integer PRIMARY KEY,
    test_name text NOT NULL,
    ok boolean NOT NULL,
    detail text NOT NULL
);

CREATE OR REPLACE FUNCTION pg_temp.check_case(
    p_id integer,
    p_name text,
    p_ok boolean,
    p_detail text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_temp, pg_catalog
AS $$
    INSERT INTO _s3_tst04_results (id, test_name, ok, detail)
    VALUES (p_id, p_name, p_ok, p_detail)
    ON CONFLICT (id) DO UPDATE
    SET test_name = EXCLUDED.test_name,
        ok = EXCLUDED.ok,
        detail = EXCLUDED.detail;
$$;

CREATE TEMP TABLE pg_temp._s3_tst04_users (
    actor text PRIMARY KEY,
    user_id uuid NOT NULL UNIQUE,
    email text NOT NULL UNIQUE,
    role_code text NOT NULL
);

INSERT INTO pg_temp._s3_tst04_users (actor, user_id, email, role_code)
SELECT v.actor, gen_random_uuid(),
       's3-tst-04-' || v.actor || '-' || gen_random_uuid() || '@hope.invalid',
       v.role_code
FROM (VALUES
    ('fixture_admin', 'superadmin'),
    ('no_hr', 'user'),
    ('employee_reader', 'user'),
    ('add_only', 'user'),
    ('edit_only', 'user'),
    ('delete_only', 'user'),
    ('view_only', 'user'),
    ('view_add', 'user'),
    ('view_edit', 'user'),
    ('view_delete', 'user'),
    ('full_history', 'user')
) AS v(actor, role_code);

INSERT INTO auth.users (id, email)
SELECT user_id, email FROM pg_temp._s3_tst04_users;

INSERT INTO public.app_user (
    id, email, first_name, last_name, role_id, account_status, is_blocked
)
SELECT u.user_id, u.email, 'QA', u.actor, r.role_id, 'active', false
FROM pg_temp._s3_tst04_users AS u
JOIN public.app_role AS r ON r.role_code = u.role_code;

CREATE TEMP TABLE pg_temp._s3_tst04_rights (
    actor text NOT NULL,
    right_code text NOT NULL
);

INSERT INTO pg_temp._s3_tst04_rights (actor, right_code) VALUES
    ('employee_reader', 'add_employee'),
    ('add_only', 'add_job_history'),
    ('edit_only', 'edit_job_history'),
    ('delete_only', 'delete_job_history'),
    ('view_only', 'view_job_history'),
    ('view_add', 'view_job_history'),
    ('view_add', 'add_job_history'),
    ('view_edit', 'view_job_history'),
    ('view_edit', 'edit_job_history'),
    ('view_delete', 'view_job_history'),
    ('view_delete', 'delete_job_history'),
    ('full_history', 'view_job_history'),
    ('full_history', 'add_job_history'),
    ('full_history', 'edit_job_history'),
    ('full_history', 'delete_job_history');

SELECT set_config(
    'request.jwt.claims',
    json_build_object(
        'sub', (SELECT user_id::text FROM pg_temp._s3_tst04_users WHERE actor = 'fixture_admin'),
        'role', 'authenticated'
    )::text,
    true
);

INSERT INTO public.user_permission (user_id, right_id)
SELECT u.user_id, rc.right_id
FROM pg_temp._s3_tst04_rights AS tr
JOIN pg_temp._s3_tst04_users AS u USING (actor)
JOIN public.rights_catalog AS rc
  ON rc.right_code = tr.right_code
 AND rc.is_active;

INSERT INTO public.department (deptcode, deptname)
VALUES ('QAT', 'QA Fixture');
INSERT INTO public.job (jobcode, jobdesc)
VALUES ('QA01', 'QA Fixture Job');
INSERT INTO public.employee (empno, lastname, firstname, gender, hiredate)
VALUES ('QA001', 'Fixture', 'Salary', 'F', '2025-01-01');
INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
VALUES ('QA001', 'QA01', '2025-01-01', 123456.78, 'QAT');
INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
VALUES ('QA001', 'QA01', '2024-01-01', 98765.43, 'QAT');
UPDATE public.jobhistory SET is_deleted = true
WHERE empno = 'QA001' AND effdate = '2024-01-01';

SELECT pg_temp.check_case(
    1,
    'HR catalogue contains the four Job History rights',
    (
        SELECT count(*) = 4
        FROM public.rights_catalog AS rc
        JOIN public.module AS m USING (module_id)
        WHERE m.module_code = 'human_resources'
          AND rc.right_code IN (
              'view_job_history', 'add_job_history',
              'edit_job_history', 'delete_job_history'
          )
          AND rc.is_active
    ),
    'Expected view/add/edit/delete Job History rights.'
);

-- A user with no HR rights cannot read salary or Job History.
SELECT set_config(
    'request.jwt.claims',
    json_build_object('sub', (SELECT user_id::text FROM pg_temp._s3_tst04_users WHERE actor = 'no_hr'),
                      'role', 'authenticated')::text,
    true
);
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_case(
    2,
    'No-right user cannot read Job History',
    (SELECT count(*) FROM public.jobhistory WHERE empno = 'QA001') = 0,
    'Direct SELECT must return no fixture row.'
);
RESET ROLE;

-- Employee access is independent from Job History/salary access.
SELECT set_config(
    'request.jwt.claims',
    json_build_object('sub', (SELECT user_id::text FROM pg_temp._s3_tst04_users WHERE actor = 'employee_reader'),
                      'role', 'authenticated')::text,
    true
);
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_case(
    3,
    'Employee action user can read the employee but not Job History',
    (SELECT count(*) FROM public.employee WHERE empno = 'QA001') = 1
    AND (SELECT count(*) FROM public.jobhistory WHERE empno = 'QA001') = 0,
    'add_employee must not imply view_job_history.'
);
DO $$
DECLARE
    v_salary_rows integer := 0;
    v_salary numeric;
BEGIN
    IF has_table_privilege(current_user, 'public.employee_current_job', 'SELECT') THEN
        EXECUTE
            'SELECT count(*), min(salary) FROM public.employee_current_job ' ||
            'WHERE empno = ''QA001'' AND salary IS NOT NULL'
        INTO v_salary_rows, v_salary;
        PERFORM pg_temp.check_case(
            4,
            'Employee-current-job view does not leak salary without view_job_history',
            v_salary_rows = 0,
            format('Visible salary rows: %s; salary value: %s', v_salary_rows, v_salary)
        );
    ELSE
        PERFORM pg_temp.check_case(
            4,
            'Employee-current-job view is not granted to authenticated',
            true,
            'The role cannot query this view directly.'
        );
    END IF;
END
$$;
RESET ROLE;

-- Users with no HR rights must not read salary through the current-job view.
SELECT set_config(
    'request.jwt.claims',
    json_build_object('sub', (SELECT user_id::text FROM pg_temp._s3_tst04_users WHERE actor = 'no_hr'),
                      'role', 'authenticated')::text,
    true
);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
    v_salary_rows integer := 0;
    v_salary numeric;
BEGIN
    IF has_table_privilege(current_user, 'public.employee_current_job', 'SELECT') THEN
        EXECUTE
            'SELECT count(*), min(salary) FROM public.employee_current_job ' ||
            'WHERE empno = ''QA001'' AND salary IS NOT NULL'
        INTO v_salary_rows, v_salary;
        PERFORM pg_temp.check_case(
            24,
            'No-right user cannot read salary through employee-current-job view',
            v_salary_rows = 0,
            format('Visible salary rows: %s; salary value: %s', v_salary_rows, v_salary)
        );
    ELSE
        PERFORM pg_temp.check_case(
            24,
            'Employee-current-job view is not granted to authenticated',
            true,
            'The role cannot query this view directly.'
        );
    END IF;
END
$$;
RESET ROLE;

-- Write-only rights do not imply Job History read access.
SELECT set_config(
    'request.jwt.claims',
    json_build_object('sub', (SELECT user_id::text FROM pg_temp._s3_tst04_users WHERE actor = 'add_only'),
                      'role', 'authenticated')::text,
    true
);
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_case(
    5,
    'Add-only user cannot read Job History',
    (SELECT count(*) FROM public.jobhistory WHERE empno = 'QA001') = 0,
    'add_job_history must not imply view_job_history.'
);
INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
VALUES ('QA001', 'QA01', '2025-01-02', 65432.10, 'QAT');
RESET ROLE;
SELECT pg_temp.check_case(
    6,
    'Add-only user can add a Job History row',
    EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'QA001' AND effdate = '2025-01-02' AND salary = 65432.10
    ),
    'The add right is independent of read access.'
);

SELECT set_config(
    'request.jwt.claims',
    json_build_object('sub', (SELECT user_id::text FROM pg_temp._s3_tst04_users WHERE actor = 'edit_only'),
                      'role', 'authenticated')::text,
    true
);
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_case(
    7,
    'Edit-only user cannot read Job History',
    (SELECT count(*) FROM public.jobhistory WHERE empno = 'QA001') = 0,
    'edit_job_history must not imply view_job_history.'
);
RESET ROLE;

SELECT set_config(
    'request.jwt.claims',
    json_build_object('sub', (SELECT user_id::text FROM pg_temp._s3_tst04_users WHERE actor = 'delete_only'),
                      'role', 'authenticated')::text,
    true
);
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_case(
    8,
    'Delete-only user cannot read Job History',
    (SELECT count(*) FROM public.jobhistory WHERE empno = 'QA001') = 0,
    'delete_job_history must not imply view_job_history.'
);
RESET ROLE;

-- View-only grants the sensitive read but no write action.
SELECT set_config(
    'request.jwt.claims',
    json_build_object('sub', (SELECT user_id::text FROM pg_temp._s3_tst04_users WHERE actor = 'view_only'),
                      'role', 'authenticated')::text,
    true
);
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_case(
    9,
    'View-only user sees the permitted salary',
    EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'QA001' AND effdate = '2025-01-01' AND salary = 123456.78
    ),
    'The explicit view right permits the active row.'
);
DO $$
DECLARE
    v_denied boolean := false;
BEGIN
    BEGIN
        INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
        VALUES ('QA001', 'QA01', '2025-01-10', 11111.11, 'QAT');
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_case(10, 'View-only cannot add', v_denied,
                               'add_job_history is required.');
END
$$;
DO $$
DECLARE
    v_denied boolean := false;
BEGIN
    BEGIN
        PERFORM public.update_job_history_salary('QA001', 'QA01', '2025-01-01', 22222.22);
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_case(11, 'View-only cannot edit salary through the RPC', v_denied,
                               'edit_job_history is required.');
END
$$;
DO $$
DECLARE
    v_denied boolean := false;
BEGIN
    BEGIN
        PERFORM public.set_job_history_deleted('QA001', 'QA01', '2025-01-01', true);
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_case(12, 'View-only cannot delete through the RPC', v_denied,
                               'delete_job_history is required.');
END
$$;
DO $$
DECLARE
    v_denied boolean := false;
BEGIN
    BEGIN
        PERFORM public.set_job_history_deleted('QA001', 'QA01', '2024-01-01', false);
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_case(20, 'View-only cannot restore a deleted row',
                               v_denied,
                               'delete_job_history is required to restore.');
END
$$;
RESET ROLE;

-- View + add: create is allowed; edit and delete remain denied.
SELECT set_config(
    'request.jwt.claims',
    json_build_object('sub', (SELECT user_id::text FROM pg_temp._s3_tst04_users WHERE actor = 'view_add'),
                      'role', 'authenticated')::text,
    true
);
SET LOCAL ROLE authenticated;
INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
VALUES ('QA001', 'QA01', '2025-01-03', 33333.33, 'QAT');
SELECT pg_temp.check_case(
    13,
    'View + add permits a new row',
    EXISTS (SELECT 1 FROM public.jobhistory
            WHERE empno = 'QA001' AND effdate = '2025-01-03'),
    'The add right permits creation.'
);
DO $$
DECLARE
    v_denied boolean := false;
BEGIN
    BEGIN
        PERFORM public.update_job_history_salary('QA001', 'QA01', '2025-01-01', 44444.44);
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_case(14, 'View + add cannot edit through the RPC', v_denied,
                               'edit_job_history is not granted.');
END
$$;
DO $$
DECLARE
    v_denied boolean := false;
BEGIN
    BEGIN
        PERFORM public.set_job_history_deleted('QA001', 'QA01', '2025-01-01', true);
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_case(21, 'View + add cannot delete through the RPC', v_denied,
                               'delete_job_history is not granted.');
END
$$;
RESET ROLE;

-- View + edit: edit is allowed; add and delete remain denied.
SELECT set_config(
    'request.jwt.claims',
    json_build_object('sub', (SELECT user_id::text FROM pg_temp._s3_tst04_users WHERE actor = 'view_edit'),
                      'role', 'authenticated')::text,
    true
);
SET LOCAL ROLE authenticated;
SELECT public.update_job_history_salary('QA001', 'QA01', '2025-01-01', 54321.99);
SELECT pg_temp.check_case(
    15,
    'View + edit can update salary',
    EXISTS (SELECT 1 FROM public.jobhistory
            WHERE empno = 'QA001' AND effdate = '2025-01-01' AND salary = 54321.99),
    'The edit right permits the salary change.'
);
DO $$
DECLARE
    v_denied boolean := false;
BEGIN
    BEGIN
        INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
        VALUES ('QA001', 'QA01', '2025-01-11', 55555.55, 'QAT');
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_case(16, 'View + edit cannot add', v_denied,
                               'add_job_history is not granted.');
END
$$;
DO $$
DECLARE
    v_denied boolean := false;
BEGIN
    BEGIN
        PERFORM public.set_job_history_deleted('QA001', 'QA01', '2025-01-01', true);
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_case(22, 'View + edit cannot delete through the RPC', v_denied,
                               'delete_job_history is not granted.');
END
$$;
RESET ROLE;

-- View + delete: delete/restore is allowed; add and edit remain denied.
SELECT set_config(
    'request.jwt.claims',
    json_build_object('sub', (SELECT user_id::text FROM pg_temp._s3_tst04_users WHERE actor = 'view_delete'),
                      'role', 'authenticated')::text,
    true
);
SET LOCAL ROLE authenticated;
SELECT public.set_job_history_deleted('QA001', 'QA01', '2025-01-01', true);
SELECT public.set_job_history_deleted('QA001', 'QA01', '2025-01-01', false);
SELECT pg_temp.check_case(
    17,
    'View + delete can delete and restore',
    EXISTS (SELECT 1 FROM public.jobhistory
            WHERE empno = 'QA001' AND effdate = '2025-01-01' AND NOT is_deleted),
    'The delete right permits both status transitions.'
);
DO $$
DECLARE
    v_denied boolean := false;
BEGIN
    BEGIN
        PERFORM public.update_job_history_salary('QA001', 'QA01', '2025-01-01', 66666.66);
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_case(18, 'View + delete cannot edit salary through the RPC', v_denied,
                               'edit_job_history is not granted.');
END
$$;
DO $$
DECLARE
    v_denied boolean := false;
BEGIN
    BEGIN
        INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
        VALUES ('QA001', 'QA01', '2025-01-12', 77777.77, 'QAT');
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_case(23, 'View + delete cannot add', v_denied,
                               'add_job_history is not granted.');
END
$$;
RESET ROLE;

-- Full Job History rights allow the full action set.
SELECT set_config(
    'request.jwt.claims',
    json_build_object('sub', (SELECT user_id::text FROM pg_temp._s3_tst04_users WHERE actor = 'full_history'),
                      'role', 'authenticated')::text,
    true
);
SET LOCAL ROLE authenticated;
INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
VALUES ('QA001', 'QA01', '2025-01-04', 77777.77, 'QAT');
SELECT public.update_job_history_salary('QA001', 'QA01', '2025-01-04', 88888.88);
SELECT public.set_job_history_deleted('QA001', 'QA01', '2025-01-04', true);
SELECT public.set_job_history_deleted('QA001', 'QA01', '2025-01-04', false);
SELECT pg_temp.check_case(
    19,
    'Full Job History rights allow read, add, edit, delete, and restore',
    EXISTS (SELECT 1 FROM public.jobhistory
            WHERE empno = 'QA001' AND effdate = '2025-01-04'
              AND salary = 88888.88 AND NOT is_deleted),
    'The full-right account should retain the restored edited row.'
);
RESET ROLE;

-- Write-only edit access uses the RPC and does not gain a history read.
SELECT set_config(
    'request.jwt.claims',
    json_build_object('sub', (SELECT user_id::text FROM pg_temp._s3_tst04_users WHERE actor = 'edit_only'),
                      'role', 'authenticated')::text,
    true
);
SET LOCAL ROLE authenticated;
SELECT public.update_job_history_salary('QA001', 'QA01', '2025-01-01', 23456.78);
SELECT set_config(
    's3_tst04.edit_only_visible_rows',
    (SELECT count(*)::text FROM public.employee_current_job WHERE empno = 'QA001'),
    true
);
RESET ROLE;
SELECT pg_temp.check_case(
    25,
    'Edit-only caller can update salary through the RPC without reading history',
    current_setting('s3_tst04.edit_only_visible_rows') = '0'
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'QA001' AND jobcode = 'QA01'
          AND effdate = '2025-01-01' AND salary = 23456.78 AND NOT is_deleted
    ),
    'The RPC changes salary while the caller still cannot read the row.'
);

-- Write-only delete access can mutate the row while it stays hidden.
SELECT set_config(
    'request.jwt.claims',
    json_build_object('sub', (SELECT user_id::text FROM pg_temp._s3_tst04_users WHERE actor = 'delete_only'),
                      'role', 'authenticated')::text,
    true
);
SET LOCAL ROLE authenticated;
SELECT public.set_job_history_deleted('QA001', 'QA01', '2025-01-01', true);
SELECT set_config(
    's3_tst04.delete_only_deleted_rows',
    (SELECT count(*)::text FROM public.employee_current_job WHERE empno = 'QA001'),
    true
);
RESET ROLE;
SELECT set_config(
    's3_tst04.delete_only_state_after_delete',
    (SELECT is_deleted::text FROM public.jobhistory
     WHERE empno = 'QA001' AND jobcode = 'QA01' AND effdate = '2025-01-01'),
    true
);
SELECT set_config(
    'request.jwt.claims',
    json_build_object('sub', (SELECT user_id::text FROM pg_temp._s3_tst04_users WHERE actor = 'delete_only'),
                      'role', 'authenticated')::text,
    true
);
SET LOCAL ROLE authenticated;
SELECT public.set_job_history_deleted('QA001', 'QA01', '2025-01-01', false);
SELECT set_config(
    's3_tst04.delete_only_restored_rows',
    (SELECT count(*)::text FROM public.employee_current_job WHERE empno = 'QA001'),
    true
);
RESET ROLE;
SELECT pg_temp.check_case(
    26,
    'Delete-only caller can delete and restore through the RPC without reading history',
    current_setting('s3_tst04.delete_only_state_after_delete') = 'true'
    AND current_setting('s3_tst04.delete_only_deleted_rows') = '0'
    AND current_setting('s3_tst04.delete_only_restored_rows') = '0'
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'QA001' AND jobcode = 'QA01'
          AND effdate = '2025-01-01' AND NOT is_deleted
    ),
    'The RPC applies both status changes while the caller cannot read the row.'
);

-- No-right accounts cannot invoke either write RPC.
SELECT set_config(
    'request.jwt.claims',
    json_build_object('sub', (SELECT user_id::text FROM pg_temp._s3_tst04_users WHERE actor = 'no_hr'),
                      'role', 'authenticated')::text,
    true
);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
    v_edit_denied boolean := false;
    v_delete_denied boolean := false;
BEGIN
    BEGIN
        PERFORM public.update_job_history_salary('QA001', 'QA01', '2025-01-01', 11111.11);
    EXCEPTION WHEN insufficient_privilege THEN
        v_edit_denied := true;
    END;
    BEGIN
        PERFORM public.set_job_history_deleted('QA001', 'QA01', '2025-01-01', true);
    EXCEPTION WHEN insufficient_privilege THEN
        v_delete_denied := true;
    END;
    PERFORM set_config('s3_tst04.no_right_rpc_denials',
                       (v_edit_denied AND v_delete_denied)::text,
                       true);
END
$$;
RESET ROLE;
SELECT pg_temp.check_case(
    27,
    'No-right user cannot invoke either write RPC',
    current_setting('s3_tst04.no_right_rpc_denials') = 'true'
    AND EXISTS (
        SELECT 1 FROM public.jobhistory
        WHERE empno = 'QA001' AND jobcode = 'QA01'
          AND effdate = '2025-01-01' AND salary = 23456.78 AND NOT is_deleted
    ),
    'Both functions require auth.uid() and the exact action right without changing the row.'
);

SELECT id, test_name, ok, detail
FROM pg_temp._s3_tst04_results
ORDER BY id;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_temp._s3_tst04_results WHERE NOT ok) THEN
        RAISE EXCEPTION 'S3-TST-04 Job History permission tests failed.';
    END IF;
END
$$;

ROLLBACK;
