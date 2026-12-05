-- #241 regression for protected Job History create/edit RPCs.
-- Run after migrations + seed as the database owner; all fixtures roll back.
BEGIN;

CREATE FUNCTION pg_temp.expect(
    p_name text,
    p_sql text,
    p_want text DEFAULT NULL,
    p_error text DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE actual text; error_code text;
BEGIN
    BEGIN
        IF ltrim(p_sql) ~* '^(SELECT|WITH)' THEN
            EXECUTE p_sql INTO actual;
        ELSE
            EXECUTE p_sql;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS error_code = RETURNED_SQLSTATE;
    END;
    IF error_code IS DISTINCT FROM p_error
       OR (p_error IS NULL AND actual IS DISTINCT FROM p_want) THEN
        RAISE EXCEPTION '%: expected value % / error %, got value % / error %',
            p_name, p_want, p_error, actual, error_code;
    END IF;
    RAISE NOTICE 'PASS: %', p_name;
END $$;

CREATE FUNCTION pg_temp.actor(p_user uuid)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    RESET ROLE;
    PERFORM set_config(
        'request.jwt.claims',
        format('{"sub":"%s","role":"authenticated"}', p_user),
        true
    );
    SET LOCAL ROLE authenticated;
END $$;

INSERT INTO auth.users(id, email) VALUES
    ('eeeeeeee-0241-4000-8000-000000000051','rpc-add@hope.example'),
    ('eeeeeeee-0241-4000-8000-000000000052','rpc-edit@hope.example'),
    ('eeeeeeee-0241-4000-8000-000000000053','rpc-view-edit@hope.example'),
    ('eeeeeeee-0241-4000-8000-000000000054','rpc-view@hope.example'),
    ('eeeeeeee-0241-4000-8000-000000000055','rpc-delete@hope.example'),
    ('eeeeeeee-0241-4000-8000-000000000056','rpc-parent-delete@hope.example'),
    ('eeeeeeee-0241-4000-8000-000000000057','rpc-edit-no-view@hope.example'),
    ('eeeeeeee-0241-4000-8000-000000000058','rpc-admin-view@hope.example');

INSERT INTO public.app_user(id, email, first_name, last_name, role_id, account_status)
SELECT u.id, u.email, 'RPC', 'Test', r.role_id, 'active'
FROM auth.users AS u
CROSS JOIN public.app_role AS r
WHERE u.id IN (
    'eeeeeeee-0241-4000-8000-000000000051',
    'eeeeeeee-0241-4000-8000-000000000052',
    'eeeeeeee-0241-4000-8000-000000000053',
    'eeeeeeee-0241-4000-8000-000000000054',
    'eeeeeeee-0241-4000-8000-000000000055',
    'eeeeeeee-0241-4000-8000-000000000056',
    'eeeeeeee-0241-4000-8000-000000000057',
    'eeeeeeee-0241-4000-8000-000000000058'
) AND r.role_code = 'user';

INSERT INTO public.user_permission(user_id, right_id)
SELECT v.user_id, rc.right_id
FROM (VALUES
    ('eeeeeeee-0241-4000-8000-000000000051'::uuid, 'add_job_history'),
    ('eeeeeeee-0241-4000-8000-000000000052'::uuid, 'edit_job_history'),
    ('eeeeeeee-0241-4000-8000-000000000053'::uuid, 'view_job_history'),
    ('eeeeeeee-0241-4000-8000-000000000053'::uuid, 'edit_job_history'),
    ('eeeeeeee-0241-4000-8000-000000000054'::uuid, 'view_job_history'),
    ('eeeeeeee-0241-4000-8000-000000000055'::uuid, 'delete_job_history'),
    ('eeeeeeee-0241-4000-8000-000000000056'::uuid, 'delete_job'),
    ('eeeeeeee-0241-4000-8000-000000000056'::uuid, 'delete_employee'),
    ('eeeeeeee-0241-4000-8000-000000000056'::uuid, 'delete_department'),
    ('eeeeeeee-0241-4000-8000-000000000057'::uuid, 'edit_job_history'),
    ('eeeeeeee-0241-4000-8000-000000000058'::uuid, 'view_job_history')
) AS v(user_id, right_code)
JOIN public.rights_catalog AS rc
  ON rc.right_code = v.right_code
 AND rc.is_active;

-- Synthetic lookup/Employee rows isolate RPC behavior from sample data.
INSERT INTO public.department(deptcode, deptname) VALUES ('R93', 'RPC Test');
INSERT INTO public.job(jobcode, jobdesc) VALUES
    ('R931', 'RPC Job One'), ('R932', 'RPC Job Two'),
    ('R933', 'RPC Archived Job'), ('R934', 'RPC Inactive Job');
INSERT INTO public.employee(empno, lastname, firstname, gender, hiredate)
VALUES ('R9301', 'RPC', 'Test', 'F', DATE '2020-01-01'),
       ('R9302', 'RPC', 'Inactive', 'F', DATE '2020-01-01');
INSERT INTO public.employee(empno, lastname, firstname, gender, hiredate, sepdate)
VALUES ('R9303', 'RPC', 'Separated', 'F', DATE '2020-01-01', DATE '2025-01-31');
INSERT INTO public.jobhistory(empno, jobcode, effdate, salary, deptcode)
VALUES ('R9303', 'R931', DATE '2020-01-01', 45000, 'R93');
INSERT INTO public.department(deptcode, deptname) VALUES ('R94', 'Inactive RPC Test');

SELECT pg_temp.expect(
    'insert RPC returns void',
    $$SELECT pg_catalog.pg_get_function_result(
        pg_catalog.to_regprocedure('public.insert_job_history(character varying,character varying,date,numeric,character varying)')
    )$$,
    'void'
);
SELECT pg_temp.expect(
    'full update RPC returns void',
    $$SELECT pg_catalog.pg_get_function_result(
        pg_catalog.to_regprocedure('public.update_job_history(character varying,character varying,date,character varying,date,numeric,character varying)')
    )$$,
    'void'
);
SELECT pg_temp.expect(
    'write RPCs are executable only by authenticated',
    $$SELECT (
        has_function_privilege('authenticated','public.insert_job_history(character varying,character varying,date,numeric,character varying)','EXECUTE')
        AND has_function_privilege('authenticated','public.update_job_history(character varying,character varying,date,character varying,date,numeric,character varying)','EXECUTE')
        AND NOT has_function_privilege('anon','public.insert_job_history(character varying,character varying,date,numeric,character varying)','EXECUTE')
        AND NOT has_function_privilege('service_role','public.update_job_history(character varying,character varying,date,character varying,date,numeric,character varying)','EXECUTE')
        AND NOT has_function_privilege('authenticated','app_private.lock_active_job_history_parents(character varying,character varying,character varying)','EXECUTE')
    )::text$$,
    'true'
);
SELECT pg_temp.expect(
    'write RPCs are security definers with empty search paths',
    $$SELECT bool_and(prosecdef AND proconfig @> ARRAY['search_path=""'])::text
      FROM pg_catalog.pg_proc
      WHERE oid IN (
        to_regprocedure('public.insert_job_history(character varying,character varying,date,numeric,character varying)'),
        to_regprocedure('public.update_job_history(character varying,character varying,date,character varying,date,numeric,character varying)')
      )$$,
    'true'
);
SELECT pg_temp.expect(
    'Employee history visibility helper is fixed-path and unavailable to anon/service_role',
    $$SELECT (
        p.prosecdef
        AND p.proconfig @> ARRAY['search_path=""']
        AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
        AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
        AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
    )::text
      FROM pg_catalog.pg_proc AS p
      WHERE p.oid = to_regprocedure('app_private.can_view_job_history_employee(character varying)')$$,
    'true'
);

SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000051');
SELECT pg_temp.expect(
    'insert rejects a missing required key',
    $sql$DO $$BEGIN
        PERFORM public.insert_job_history(NULL,'R931',DATE '2021-01-01',50000,'R93');
    END$$$sql$,
    NULL,
    '22004'
);
SELECT pg_temp.expect(
    'add right inserts without returning a row',
    $sql$DO $$BEGIN
        PERFORM public.insert_job_history('R9301','R931',DATE '2021-01-01',50000,'R93');
    END$$$sql$,
    NULL
);
SELECT pg_temp.expect('add-only cannot read its inserted salary',
    $$SELECT count(*)::text FROM public.jobhistory WHERE empno='R9301'$$,'0');
RESET ROLE;
SELECT pg_temp.expect('add RPC persisted a synthetic history row',
    $$SELECT count(*)::text FROM public.jobhistory
      WHERE empno='R9301' AND jobcode='R931' AND effdate=DATE '2021-01-01'
        AND salary=50000 AND deptcode='R93' AND NOT is_deleted$$,'1');
SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000051');
SELECT pg_temp.expect(
    'the #82 active-date index rejects a second active assignment on the same date',
    $sql$DO $$BEGIN
        PERFORM public.insert_job_history('R9301','R932',DATE '2021-01-01',50000,'R93');
    END$$$sql$,
    NULL,
    '23505'
);
RESET ROLE;
SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000051');
SELECT pg_temp.expect(
    'nullable Department is accepted',
    $sql$DO $$BEGIN
        PERFORM public.insert_job_history('R9301','R931',DATE '2021-02-01',50500,NULL);
    END$$$sql$,
    NULL
);
RESET ROLE;
SELECT pg_temp.expect('NULL Department remains NULL',
    $$SELECT (deptcode IS NULL)::text FROM public.jobhistory
      WHERE empno='R9301' AND jobcode='R931' AND effdate=DATE '2021-02-01'$$,'true');

SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000057');
SELECT pg_temp.expect(
    'edit-only user cannot add Job History',
    $sql$DO $$BEGIN
        PERFORM public.insert_job_history('R9301','R931',DATE '2021-03-01',50500,'R93');
    END$$$sql$,
    NULL,
    '42501'
);
RESET ROLE;

SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000051');
SELECT pg_temp.expect(
    'insert rejects salary below zero',
    $sql$DO $$BEGIN
        PERFORM public.insert_job_history('R9301','R931',DATE '2021-03-01',-1,'R93');
    END$$$sql$,
    NULL,
    '23514'
);
SELECT pg_temp.expect(
    'insert rejects salary above supported precision',
    $sql$DO $$BEGIN
        PERFORM public.insert_job_history('R9301','R931',DATE '2021-03-01',100000000,'R93');
    END$$$sql$,
    NULL,
    '22003'
);
SELECT pg_temp.expect(
    'insert rejects NULL salary',
    $sql$DO $$BEGIN
        PERFORM public.insert_job_history('R9301','R931',DATE '2021-03-01',NULL,'R93');
    END$$$sql$,
    NULL,
    '22004'
);
RESET ROLE;

SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000057');
SELECT pg_temp.expect(
    'edit without view cannot use full update RPC',
    $sql$DO $$BEGIN
        PERFORM public.update_job_history('R9301','R931',DATE '2021-01-01','R932',DATE '2022-01-01',52000,'R93');
    END$$$sql$,
    NULL,
    '42501'
);
RESET ROLE;

SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000054');
SELECT pg_temp.expect(
    'view-only cannot use full update RPC',
    $sql$DO $$BEGIN
        PERFORM public.update_job_history('R9301','R931',DATE '2021-01-01','R932',DATE '2022-01-01',52000,'R93');
    END$$$sql$,
    NULL,
    '42501'
);
RESET ROLE;

SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000052');
SELECT pg_temp.expect(
    'edit-only salary RPC remains available without a row response',
    $sql$DO $$BEGIN
        PERFORM public.update_job_history_salary('R9301','R931',DATE '2021-01-01',51000);
    END$$$sql$,
    NULL
);
RESET ROLE;
SELECT pg_temp.expect('write-only salary edit persisted without becoming readable',
    $$SELECT salary::text FROM public.jobhistory
      WHERE empno='R9301' AND jobcode='R931' AND effdate=DATE '2021-01-01'$$,
    '51000.00'
);

SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000053');
SELECT pg_temp.expect(
    'full update rejects a missing effective date',
    $sql$DO $$BEGIN
        PERFORM public.update_job_history('R9301','R931',DATE '2021-01-01','R932',NULL,52000,'R93');
    END$$$sql$,
    NULL,
    '22004'
);
SELECT pg_temp.expect(
    'full update rejects a negative salary',
    $sql$DO $$BEGIN
        PERFORM public.update_job_history('R9301','R931',DATE '2021-01-01','R932',DATE '2022-01-01',-1,'R93');
    END$$$sql$,
    NULL,
    '23514'
);
SELECT pg_temp.expect(
    'view plus edit can change assignment fields through RPC',
    $sql$DO $$BEGIN
        PERFORM public.update_job_history('R9301','R931',DATE '2021-01-01','R932',DATE '2022-01-01',52000,'R93');
    END$$$sql$,
    NULL
);
RESET ROLE;
SELECT pg_temp.expect('full edit changed the history key and assignment',
    $$SELECT count(*)::text FROM public.jobhistory
      WHERE empno='R9301' AND jobcode='R932' AND effdate=DATE '2022-01-01'
        AND salary=52000 AND deptcode='R93' AND NOT is_deleted$$,
    '1'
);
SELECT pg_temp.expect('latest eligible assignment reflects full edit',
    $$SELECT jobcode||':'||salary::text FROM public.employee_current_job WHERE empno='R9301'$$,
    'R932:52000.00'
);
SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000054');
SELECT pg_temp.expect(
    'authorized history viewer can read current assignment salary through the invoker view',
    $$SELECT count(*)::text FROM public.employee_current_job
      WHERE empno='R9301' AND jobcode='R932' AND salary=52000$$,
    '1'
);
RESET ROLE;

-- A deleted Job cannot be selected for a new assignment or edit.
-- The owner applies archive fixtures while retaining the authorized actor in
-- the JWT; #266 intentionally withholds parent status columns from clients.
RESET ROLE;
SELECT set_config('request.jwt.claims',
    '{"sub":"eeeeeeee-0241-4000-8000-000000000056","role":"authenticated"}', true);
UPDATE public.job SET is_deleted=true WHERE jobcode='R934';
UPDATE public.employee SET is_deleted=true WHERE empno='R9302';
UPDATE public.department SET is_deleted=true WHERE deptcode='R94';
RESET ROLE;
SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000051');
SELECT pg_temp.expect(
    'add RPC rejects an inactive Job',
    $sql$DO $$BEGIN
        PERFORM public.insert_job_history('R9301','R934',DATE '2023-01-01',53000,'R93');
    END$$$sql$,
    NULL,
    '55000'
);
SELECT pg_temp.expect(
    'add RPC rejects an inactive Employee',
    $sql$DO $$BEGIN
        PERFORM public.insert_job_history('R9302','R931',DATE '2023-01-01',53000,'R93');
    END$$$sql$,
    NULL,
    '55000'
);
SELECT pg_temp.expect(
    'add RPC rejects an inactive Department',
    $sql$DO $$BEGIN
        PERFORM public.insert_job_history('R9301','R931',DATE '2023-01-01',53000,'R94');
    END$$$sql$,
    NULL,
    '55000'
);
RESET ROLE;
SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000053');
SELECT pg_temp.expect(
    'full update RPC rejects an inactive Job',
    $sql$DO $$BEGIN
        PERFORM public.update_job_history('R9301','R932',DATE '2022-01-01','R934',DATE '2023-01-01',53000,'R93');
    END$$$sql$,
    NULL,
    '55000'
);
RESET ROLE;

-- Archive a Job after its active history is deleted, then check insert and
-- restore both serialize with the parent's inactive state.
SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000051');
SELECT pg_temp.expect(
    'add can create history for a currently active Job before archive',
    $sql$DO $$BEGIN
        PERFORM public.insert_job_history('R9301','R933',DATE '2023-01-01',53000,'R93');
    END$$$sql$,
    NULL
);
RESET ROLE;
SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000055');
SELECT pg_temp.expect(
    'history can be soft-deleted before parent archive',
    $sql$DO $$BEGIN
        PERFORM public.set_job_history_deleted('R9301','R933',DATE '2023-01-01',true);
    END$$$sql$,
    NULL
);
RESET ROLE;
SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000055');
SELECT pg_temp.expect(
    'non-manager with delete_job_history cannot restore',
    $sql$DO $$BEGIN
        PERFORM public.set_job_history_deleted('R9301','R933',DATE '2023-01-01',false);
    END$$$sql$,
    NULL,
    '42501'
);
RESET ROLE;
SELECT set_config('request.jwt.claims',
    '{"sub":"eeeeeeee-0241-4000-8000-000000000056","role":"authenticated"}', true);
UPDATE public.job SET is_deleted=true WHERE jobcode='R933';
RESET ROLE;

SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000051');
SELECT pg_temp.expect(
    'add rejects an archived Job',
    $sql$DO $$BEGIN
        PERFORM public.insert_job_history('R9301','R933',DATE '2023-02-01',53000,'R93');
    END$$$sql$,
    NULL,
    '55000'
);
RESET ROLE;
UPDATE public.app_user
SET role_id = (SELECT role_id FROM public.app_role WHERE role_code = 'admin')
WHERE id = 'eeeeeeee-0241-4000-8000-000000000055';
SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000055');
SELECT pg_temp.expect(
    'restore rejects history with an archived parent',
    $sql$DO $$BEGIN
        PERFORM public.set_job_history_deleted('R9301','R933',DATE '2023-01-01',false);
    END$$$sql$,
    NULL,
    '55000'
);
RESET ROLE;

SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000054');
SELECT pg_temp.expect(
    'View Job History cannot read a separated Employee history row',
    $$SELECT count(*)::text FROM public.jobhistory WHERE empno='R9303'$$,
    '0'
);
SELECT pg_temp.expect(
    'View Job History cannot resolve a separated current assignment',
    $$SELECT count(*)::text FROM public.employee_current_job WHERE empno='R9303'$$,
    '0'
);
RESET ROLE;
UPDATE public.app_user
SET role_id = (SELECT role_id FROM public.app_role WHERE role_code = 'admin')
WHERE id = 'eeeeeeee-0241-4000-8000-000000000058';
SELECT pg_temp.actor('eeeeeeee-0241-4000-8000-000000000058');
SELECT pg_temp.expect(
    'Admin retains access to a separated Employee history row',
    $$SELECT count(*)::text FROM public.jobhistory WHERE empno='R9303'$$,
    '1'
);
RESET ROLE;

ROLLBACK;
