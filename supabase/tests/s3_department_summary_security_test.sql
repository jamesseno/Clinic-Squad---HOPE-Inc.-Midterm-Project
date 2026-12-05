-- Rollback-only Data API and Department action-right regression tests.
-- Run after S3 HR access and the current Job History privacy migration.

DO $$
BEGIN
    IF pg_catalog.current_database() <> 's3_dept_rls_disposable'
       OR pg_catalog.inet_server_addr() IS NOT NULL
       OR pg_catalog.current_setting('server_version') <> '17.11'
       OR pg_catalog.current_setting('listen_addresses') <> '' THEN
        RAISE EXCEPTION 'Department summary tests require the guarded local PostgreSQL 17.11 disposable database.';
    END IF;
END
$$;

BEGIN;

CREATE TEMP TABLE _s3_department_summary_results (
    id integer PRIMARY KEY,
    name text NOT NULL,
    ok boolean NOT NULL,
    detail text NOT NULL
);

CREATE OR REPLACE FUNCTION pg_temp.check_department_summary(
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
    INSERT INTO pg_temp._s3_department_summary_results (id, name, ok, detail)
    VALUES (p_id, p_name, p_ok, p_detail)
    ON CONFLICT (id) DO UPDATE
       SET name = EXCLUDED.name, ok = EXCLUDED.ok, detail = EXCLUDED.detail;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.check_department_summary(integer, text, boolean, text)
    TO anon, authenticated;

INSERT INTO auth.users (id, email) VALUES
    ('77777777-0000-4000-8000-000000000001', 'dept-summary-fixture@hope.example'),
    ('77777777-0000-4000-8000-000000000002', 'dept-summary-active@hope.example'),
    ('77777777-0000-4000-8000-000000000003', 'dept-summary-pending@hope.example'),
    ('77777777-0000-4000-8000-000000000004', 'dept-summary-blocked@hope.example');

INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status, is_blocked)
SELECT v.id, v.email, v.first_name, v.last_name, r.role_id, v.account_status, v.is_blocked
FROM (
    VALUES
      ('77777777-0000-4000-8000-000000000001'::uuid, 'dept-summary-fixture@hope.example', 'Dept', 'Fixture', 'superadmin', 'active', false),
      ('77777777-0000-4000-8000-000000000002'::uuid, 'dept-summary-active@hope.example', 'Active', 'Lookup', 'user', 'active', false),
      ('77777777-0000-4000-8000-000000000003'::uuid, 'dept-summary-pending@hope.example', 'Pending', 'Lookup', 'user', 'pending', false),
      ('77777777-0000-4000-8000-000000000004'::uuid, 'dept-summary-blocked@hope.example', 'Blocked', 'Lookup', 'user', 'active', true)
) AS v(id, email, first_name, last_name, role_code, account_status, is_blocked)
JOIN public.app_role AS r ON r.role_code = v.role_code;

SET LOCAL request.jwt.claim.sub = '77777777-0000-4000-8000-000000000001';
INSERT INTO public.department (deptcode, deptname)
VALUES ('D91', 'Lookup Active'), ('D92', 'Lookup Archived');
UPDATE public.department SET is_deleted = true WHERE deptcode = 'D92';

-- Simulate broad Data API grants so the following denials must come from RLS and action guards.
GRANT SELECT, INSERT, UPDATE ON TABLE public.department TO PUBLIC, anon, authenticated;

SELECT pg_temp.check_department_summary(
    1,
    'view grants expose only lookup columns to authenticated',
    NOT has_table_privilege('anon', 'public.department_summary', 'SELECT')
    AND NOT has_column_privilege('anon', 'public.department_summary', 'deptcode', 'SELECT')
    AND NOT has_column_privilege('anon', 'public.department_summary', 'deptname', 'SELECT')
    AND has_column_privilege('authenticated', 'public.department_summary', 'deptcode', 'SELECT')
    AND has_column_privilege('authenticated', 'public.department_summary', 'deptname', 'SELECT')
    AND NOT has_column_privilege('authenticated', 'public.department_summary', 'employee_count', 'SELECT')
    AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_class AS c,
             LATERAL pg_catalog.aclexplode(
                 COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))
             ) AS acl
        WHERE c.oid = 'public.department_summary'::regclass
          AND acl.grantee = 0
          AND acl.privilege_type = 'SELECT'
    )
    AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_attribute AS a
        CROSS JOIN LATERAL pg_catalog.aclexplode(a.attacl) AS acl
        WHERE a.attrelid = 'public.department_summary'::regclass
          AND a.attnum > 0
          AND NOT a.attisdropped
          AND a.attacl IS NOT NULL
          AND acl.grantee = 0
          AND acl.privilege_type = 'SELECT'
    )
    AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_attribute AS a
        WHERE a.attrelid = 'public.department_summary'::regclass
          AND a.attnum > 0
          AND NOT a.attisdropped
          AND has_column_privilege('anon', 'public.department_summary', a.attname, 'SELECT')
    )
    AND EXISTS (
        SELECT 1
        FROM pg_catalog.pg_class AS c
        WHERE c.oid = 'public.department_summary'::regclass
          AND COALESCE(c.reloptions, ARRAY[]::text[]) @> ARRAY[
              'security_barrier=true', 'security_invoker=false'
          ]::text[]
    ),
    'PUBLIC/anon have no relation or column SELECT; authenticated receives only deptcode/deptname.'
);

SET LOCAL ROLE anon;
DO $$
DECLARE
    v_sqlstate text;
BEGIN
    BEGIN
        PERFORM deptcode FROM public.department_summary LIMIT 1;
    EXCEPTION WHEN insufficient_privilege THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    END;
    PERFORM pg_temp.check_department_summary(
        2,
        'anon cannot query department_summary',
        COALESCE(v_sqlstate = '42501', false),
        pg_catalog.format('anon query returned SQLSTATE %s', COALESCE(v_sqlstate, 'success'))
    );
END
$$;
RESET ROLE;

SET LOCAL request.jwt.claim.sub = '77777777-0000-4000-8000-000000000002';
SET LOCAL ROLE authenticated;
DO $$
DECLARE
    v_active_lookup_count integer;
    v_inactive_lookup_count integer;
    v_base_lookup_count integer;
    v_base_status_count integer;
    v_employee_count_denied boolean := false;
BEGIN
    SELECT count(*) INTO v_active_lookup_count
    FROM public.department_summary
    WHERE deptcode = 'D91' AND deptname = 'Lookup Active';
    SELECT count(*) INTO v_inactive_lookup_count
    FROM public.department_summary
    WHERE deptcode = 'D92';
    SELECT count(*) INTO v_base_lookup_count
    FROM public.department
    WHERE deptcode = 'D91';
    SELECT count(*) INTO v_base_status_count
    FROM public.department
    WHERE deptcode = 'D91' AND is_deleted = false AND stamp IS NOT NULL;
    BEGIN
        PERFORM employee_count FROM public.department_summary WHERE deptcode = 'D91';
    EXCEPTION WHEN insufficient_privilege THEN
        v_employee_count_denied := true;
    END;
    PERFORM pg_temp.check_department_summary(
        3,
        'active authenticated no-right user sees active code/name only',
        v_active_lookup_count = 1 AND v_inactive_lookup_count = 0
        AND v_base_lookup_count = 0 AND v_base_status_count = 0
        AND v_employee_count_denied,
        pg_catalog.format('view active=%s inactive=%s base=%s status/stamp=%s employee_count denied=%s',
                          v_active_lookup_count, v_inactive_lookup_count, v_base_lookup_count,
                          v_base_status_count, v_employee_count_denied)
    );
END
$$;
RESET ROLE;

SET LOCAL request.jwt.claim.sub = '77777777-0000-4000-8000-000000000003';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_department_summary(
    4,
    'pending authenticated account sees an empty Department summary view',
    (SELECT count(*) = 0 FROM public.department_summary),
    'Pending app_user profiles are not eligible for the Department lookup.'
);
RESET ROLE;

SET LOCAL request.jwt.claim.sub = '77777777-0000-4000-8000-000000000004';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_department_summary(
    5,
    'blocked authenticated account sees an empty Department summary view',
    (SELECT count(*) = 0 FROM public.department_summary),
    'Blocked app_user profiles are not eligible for the Department lookup.'
);
RESET ROLE;

SET LOCAL request.jwt.claim.sub = '77777777-0000-4000-8000-000000000002';
SET LOCAL ROLE authenticated;
DO $$
DECLARE
    v_sqlstate text;
    v_rows bigint;
BEGIN
    BEGIN
        INSERT INTO public.department (deptcode, deptname) VALUES ('D93', 'No-right insert');
    EXCEPTION WHEN insufficient_privilege THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    END;
    PERFORM pg_temp.check_department_summary(
        6,
        'insert without add_department is denied',
        COALESCE(v_sqlstate = '42501', false),
        pg_catalog.format('insert returned SQLSTATE %s', COALESCE(v_sqlstate, 'success'))
    );

    UPDATE public.department SET deptname = 'No-right edit' WHERE deptcode = 'D91';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    PERFORM pg_temp.check_department_summary(7, 'name edit without edit_department changes no rows', v_rows = 0,
        pg_catalog.format('updated rows=%s', v_rows));

    UPDATE public.department SET is_deleted = true WHERE deptcode = 'D91';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    PERFORM pg_temp.check_department_summary(8, 'Status change without delete_department changes no rows', v_rows = 0,
        pg_catalog.format('updated rows=%s', v_rows));

    UPDATE public.department SET stamp = 'SPOOFED' WHERE deptcode = 'D91';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    PERFORM pg_temp.check_department_summary(9, 'Stamp change without edit_department changes no rows', v_rows = 0,
        pg_catalog.format('updated rows=%s', v_rows));
END
$$;
RESET ROLE;

SELECT pg_temp.check_department_summary(
    10,
    'denied mutations leave the active lookup row unchanged',
    (SELECT deptname = 'Lookup Active' AND NOT is_deleted AND stamp <> 'SPOOFED'
     FROM public.department WHERE deptcode = 'D91')
    AND NOT EXISTS (SELECT 1 FROM public.department WHERE deptcode = 'D93'),
    'The no-right operations did not alter Status, Stamp, or lookup values.'
);

SELECT pg_temp.check_department_summary(
    11,
    'RLS tests run while broad Department table privileges are present',
    has_table_privilege('anon', 'public.department', 'SELECT')
    AND has_table_privilege('authenticated', 'public.department', 'SELECT')
    AND has_table_privilege('authenticated', 'public.department', 'INSERT')
    AND has_table_privilege('authenticated', 'public.department', 'UPDATE'),
    'The row policies and action guard—not missing table grants—deny unauthorized access.'
);

SELECT pg_temp.check_department_summary(
    12,
    'department_read is the base or scoped Job History policy',
    EXISTS (
        SELECT 1
        FROM pg_catalog.pg_policy AS p
        WHERE p.polrelid = 'public.department'::regclass
          AND p.polname = 'department_read'
          AND p.polpermissive
          AND p.polcmd = 'r'
          AND p.polroles = ARRAY[(SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')]
          AND pg_catalog.lower(pg_catalog.regexp_replace(
                pg_catalog.pg_get_expr(p.polqual, p.polrelid), '[[:space:]]+', '', 'g'
              )) = ANY (ARRAY[$read$(app_private.has_right('view_department'::text)orapp_private.has_right('add_department'::text)orapp_private.has_right('edit_department'::text)orapp_private.has_right('delete_department'::text))$read$, $read$(app_private.has_right('view_department'::text)orapp_private.has_right('add_department'::text)orapp_private.has_right('edit_department'::text)orapp_private.has_right('delete_department'::text)or(app_private.has_right('view_job_history'::text)and(exists(select1fromjobhistoryhistorywhere(((history.deptcode)::text=(department.deptcode)::text)and((nothistory.is_deleted)or(app_private.current_role_code()=any(array['admin'::text,'superadmin'::text]))))))))$read$])
    ),
    'The history lookup may expose only departments referenced by history visible to that role.'
);

SELECT id, name, ok, detail FROM pg_temp._s3_department_summary_results ORDER BY id;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_temp._s3_department_summary_results WHERE NOT ok) THEN
        RAISE EXCEPTION 'Department summary security regression tests failed.';
    END IF;
END
$$;

ROLLBACK;
