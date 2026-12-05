-- Test the read-only Sales option RPC boundary in a disposable database.
-- All fixture rows, user rights, and mutations are rolled back.

BEGIN;

CREATE TEMP TABLE _s4_dev_01_option_results (
    id integer PRIMARY KEY,
    name text NOT NULL,
    ok boolean NOT NULL,
    detail text NOT NULL
);

CREATE OR REPLACE FUNCTION pg_temp.check_sales_option(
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
    INSERT INTO pg_temp._s4_dev_01_option_results (id, name, ok, detail)
    VALUES (p_id, p_name, p_ok, p_detail)
    ON CONFLICT (id) DO UPDATE
    SET name = EXCLUDED.name,
        ok = EXCLUDED.ok,
        detail = EXCLUDED.detail;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.check_sales_option(integer, text, boolean, text)
    TO anon, authenticated;

INSERT INTO auth.users (id, email) VALUES
    ('11111111-0000-4000-8000-000000000901', 's4-options-add-sale@hope.example'),
    ('11111111-0000-4000-8000-000000000902', 's4-options-no-right@hope.example'),
    ('11111111-0000-4000-8000-000000000903', 's4-options-blocked@hope.example'),
    ('11111111-0000-4000-8000-000000000904', 's4-options-fixture@hope.example')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_user (
    id, email, first_name, last_name, role_id, account_status, is_blocked
)
SELECT v.id, v.email, v.first_name, v.last_name, r.role_id, 'active', v.is_blocked
FROM (
    VALUES
      ('11111111-0000-4000-8000-000000000901'::uuid, 's4-options-add-sale@hope.example', 'Sale', 'Creator', 'user', false),
      ('11111111-0000-4000-8000-000000000902'::uuid, 's4-options-no-right@hope.example', 'No', 'Right', 'user', false),
      ('11111111-0000-4000-8000-000000000903'::uuid, 's4-options-blocked@hope.example', 'Blocked', 'Creator', 'user', true),
      ('11111111-0000-4000-8000-000000000904'::uuid, 's4-options-fixture@hope.example', 'Fixture', 'Writer', 'superadmin', false)
) AS v(id, email, first_name, last_name, role_code, is_blocked)
JOIN public.app_role AS r ON r.role_code = v.role_code
ON CONFLICT (id) DO UPDATE
SET role_id = EXCLUDED.role_id,
    account_status = 'active',
    is_blocked = EXCLUDED.is_blocked;

INSERT INTO public.user_permission (user_id, right_id)
SELECT v.user_id, rc.right_id
FROM (
    VALUES
      ('11111111-0000-4000-8000-000000000901'::uuid),
      ('11111111-0000-4000-8000-000000000903'::uuid)
) AS v(user_id)
JOIN public.rights_catalog AS rc ON rc.right_code = 'add_sale' AND rc.is_active
ON CONFLICT (user_id, right_id) DO UPDATE
SET is_deleted = false,
    deleted_at = NULL;

SET LOCAL request.jwt.claims =
    '{"sub":"11111111-0000-4000-8000-000000000904","email":"s4-options-fixture@hope.example","role":"authenticated"}';
INSERT INTO public.customer (custno, custname, address, payterm)
VALUES
    ('C9901', 'Alpha Medical', 'Synthetic fixture', 'COD'),
    ('C9902', 'Beta Clinic', 'Synthetic fixture', '30D'),
    ('C9903', 'Deleted Clinic', 'Synthetic fixture', 'COD');
UPDATE public.customer SET is_deleted = true WHERE custno = 'C9903';

INSERT INTO public.employee (
    empno, lastname, firstname, gender, birthdate, hiredate, sepdate
)
VALUES
    ('E9901', 'Able', 'Alpha', 'F', NULL, '2026-12-01', NULL),
    ('E9902', 'Future', 'Hire', 'F', NULL, '2026-12-02', NULL),
    ('E9903', 'Same', 'Day', 'F', NULL, '2010-01-01', '2026-12-01'),
    ('E9904', 'After', 'Date', 'F', NULL, '2010-01-01', '2026-12-02'),
    ('E9905', 'Deleted', 'Worker', 'F', NULL, '2010-01-01', NULL),
    ('E9906', 'Null', 'Hire', 'F', NULL, NULL, NULL);
UPDATE public.employee SET is_deleted = true WHERE empno = 'E9905';

SELECT pg_temp.check_sales_option(
    1,
    'RPCs are SECURITY DEFINER with empty search_path and only option fields',
    (
        SELECT p.prosecdef
           AND COALESCE(p.proconfig, ARRAY[]::text[]) @> ARRAY['search_path=""']::text[]
           AND p.proargnames = ARRAY['p_search', 'p_limit', 'p_offset', 'custno', 'custname']::text[]
        FROM pg_catalog.pg_proc AS p
        WHERE p.oid = 'public.sales_customer_options(text,integer,integer)'::regprocedure
    )
    AND (
        SELECT p.prosecdef
           AND COALESCE(p.proconfig, ARRAY[]::text[]) @> ARRAY['search_path=""']::text[]
           AND p.proargnames = ARRAY[
               'p_sales_date', 'p_search', 'p_limit', 'p_offset',
               'empno', 'firstname', 'lastname'
           ]::text[]
        FROM pg_catalog.pg_proc AS p
        WHERE p.oid = 'public.sales_employee_options(date,text,integer,integer)'::regprocedure
    ),
    'Both exposed functions use a fixed empty search path and return only the specified option fields.'
);
SELECT pg_temp.check_sales_option(
    2,
    'Only authenticated has execute access to either RPC',
    has_function_privilege('authenticated', 'public.sales_customer_options(text,integer,integer)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.sales_employee_options(date,text,integer,integer)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.sales_customer_options(text,integer,integer)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.sales_employee_options(date,text,integer,integer)', 'EXECUTE')
    AND NOT has_function_privilege('service_role', 'public.sales_customer_options(text,integer,integer)', 'EXECUTE')
    AND NOT has_function_privilege('service_role', 'public.sales_employee_options(date,text,integer,integer)', 'EXECUTE'),
    'PUBLIC, anon, and service_role receive no function execution path.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"11111111-0000-4000-8000-000000000901","email":"s4-options-add-sale@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_sales_option(
    3,
    'An add_sale-only session can call both option RPCs',
    app_private.has_right('add_sale')
    AND NOT app_private.has_right('view_customer')
    AND NOT app_private.has_right('view_employee')
    AND (SELECT array_agg(c.custno ORDER BY c.custno) = ARRAY['C9901', 'C9902']::varchar[]
         FROM public.sales_customer_options('C99', 100, 0) AS c)
    AND (SELECT array_agg(e.empno ORDER BY e.empno) = ARRAY['E9901', 'E9904']::varchar[]
         FROM public.sales_employee_options('2026-12-01', 'E99', 100, 0) AS e),
    'The effective add_sale right provides active customers and employees without customer/employee view rights.'
);
SELECT pg_temp.check_sales_option(
    4,
    'Customer options search case-insensitively and treat wildcard characters literally',
    (SELECT count(*) = 1 AND bool_and(custno = 'C9901')
     FROM public.sales_customer_options('aLpHa', 100, 0))
    AND (SELECT count(*) = 0 FROM public.sales_customer_options('%', 100, 0)),
    'Search matches customer name without interpreting percent as a wildcard.'
);
SELECT pg_temp.check_sales_option(
    5,
    'Customer pagination is ordered and excludes deleted rows',
    (SELECT count(*) = 1 AND bool_and(custno = 'C9901')
     FROM public.sales_customer_options('C99', 1, 0))
    AND (SELECT count(*) = 1 AND bool_and(custno = 'C9902')
         FROM public.sales_customer_options('C99', 1, 1))
    AND NOT EXISTS (
        SELECT 1 FROM public.sales_customer_options('C99', 100, 0) WHERE custno = 'C9903'
    ),
    'Offset paging is stable by custno and soft-deleted customers are absent.'
);
SELECT pg_temp.check_sales_option(
    6,
    'Employee options enforce Sales Date eligibility and soft deletion',
    (SELECT count(*) = 2
     FROM public.sales_employee_options('2026-12-01', 'E99', 100, 0))
    AND EXISTS (
        SELECT 1 FROM public.sales_employee_options('2026-12-01', 'E99', 100, 0)
        WHERE empno = 'E9901'
    )
    AND EXISTS (
        SELECT 1 FROM public.sales_employee_options('2026-12-01', 'E99', 100, 0)
        WHERE empno = 'E9904'
    )
    AND NOT EXISTS (
        SELECT 1 FROM public.sales_employee_options('2026-12-01', 'E99', 100, 0)
        WHERE empno IN ('E9902', 'E9903', 'E9905', 'E9906')
    ),
    'Hiredate equal to the sale date and separation after it are eligible; future, same-day separated, deleted, and NULL-hiredate employees are not.'
);
SELECT pg_temp.check_sales_option(
    7,
    'Employee search is case-insensitive and pagination is stable',
    (SELECT count(*) = 1 AND bool_and(empno = 'E9901')
     FROM public.sales_employee_options('2026-12-01', 'aLpHa', 100, 0))
    AND (SELECT count(*) = 1 AND bool_and(empno = 'E9901')
         FROM public.sales_employee_options('2026-12-01', 'E99', 1, 0))
    AND (SELECT count(*) = 1 AND bool_and(empno = 'E9904')
         FROM public.sales_employee_options('2026-12-01', 'E99', 1, 1)),
    'Employee options search only the minimal name/code fields and page by empno.'
);

DO $$
DECLARE
    customer_visible boolean := false;
    employee_visible boolean := false;
    customer_acl_denied boolean := false;
    employee_acl_denied boolean := false;
BEGIN
    BEGIN
        SELECT EXISTS (SELECT 1 FROM public.customer WHERE custno = 'C9901')
        INTO customer_visible;
    EXCEPTION WHEN insufficient_privilege THEN
        customer_acl_denied := true;
    END;
    BEGIN
        SELECT EXISTS (SELECT 1 FROM public.employee WHERE empno = 'E9901')
        INTO employee_visible;
    EXCEPTION WHEN insufficient_privilege THEN
        employee_acl_denied := true;
    END;
    PERFORM pg_temp.check_sales_option(
        8,
        'add_sale-only cannot read customer or employee base rows directly',
        (customer_acl_denied OR NOT customer_visible)
        AND (employee_acl_denied OR NOT employee_visible),
        'Base-table ACL/RLS denies the fixture rows while the narrow RPCs above return eligible options.'
    );
END
$$;

DO $$
DECLARE
    customer_denied boolean := false;
    employee_denied boolean := false;
BEGIN
    SET LOCAL request.jwt.claims =
        '{"sub":"11111111-0000-4000-8000-000000000902","email":"s4-options-no-right@hope.example","role":"authenticated"}';
    BEGIN
        PERFORM 1 FROM public.sales_customer_options();
    EXCEPTION WHEN insufficient_privilege THEN
        customer_denied := true;
    END;
    BEGIN
        PERFORM 1 FROM public.sales_employee_options('2026-12-01');
    EXCEPTION WHEN insufficient_privilege THEN
        employee_denied := true;
    END;
    PERFORM pg_temp.check_sales_option(9, 'Active user without add_sale is denied both RPCs',
        customer_denied AND employee_denied, 'Neither lookup is callable without effective add_sale.');
END
$$;

DO $$
DECLARE
    customer_denied boolean := false;
    employee_denied boolean := false;
BEGIN
    SET LOCAL request.jwt.claims =
        '{"sub":"11111111-0000-4000-8000-000000000903","email":"s4-options-blocked@hope.example","role":"authenticated"}';
    BEGIN
        PERFORM 1 FROM public.sales_customer_options();
    EXCEPTION WHEN insufficient_privilege THEN
        customer_denied := true;
    END;
    BEGIN
        PERFORM 1 FROM public.sales_employee_options('2026-12-01');
    EXCEPTION WHEN insufficient_privilege THEN
        employee_denied := true;
    END;
    PERFORM pg_temp.check_sales_option(10, 'Blocked user with an add_sale grant is denied both RPCs',
        customer_denied AND employee_denied, 'Blocked accounts have no effective add_sale right.');
END
$$;

SET LOCAL request.jwt.claims = '{}';
DO $$
DECLARE
    customer_denied boolean := false;
    employee_denied boolean := false;
BEGIN
    BEGIN
        PERFORM 1 FROM public.sales_customer_options();
    EXCEPTION WHEN insufficient_privilege THEN
        customer_denied := true;
    END;
    BEGIN
        PERFORM 1 FROM public.sales_employee_options('2026-12-01');
    EXCEPTION WHEN insufficient_privilege THEN
        employee_denied := true;
    END;
    PERFORM pg_temp.check_sales_option(11, 'Authenticated role without auth.uid is denied',
        current_setting('request.jwt.claims', true) = '{}'
        AND customer_denied AND employee_denied,
        'A database role without a signed-in user cannot use the option RPCs.');
END
$$;

RESET ROLE;
SET LOCAL request.jwt.claims = '{}';
SET LOCAL ROLE anon;
DO $$
DECLARE
    customer_denied boolean := false;
    employee_denied boolean := false;
BEGIN
    BEGIN
        PERFORM 1 FROM public.sales_customer_options();
    EXCEPTION WHEN insufficient_privilege THEN
        customer_denied := true;
    END;
    BEGIN
        PERFORM 1 FROM public.sales_employee_options('2026-12-01');
    EXCEPTION WHEN insufficient_privilege THEN
        employee_denied := true;
    END;
    PERFORM pg_temp.check_sales_option(12, 'anon cannot execute either option RPC',
        customer_denied AND employee_denied, 'The exposed lookup functions are authenticated-only.');
END
$$;
RESET ROLE;

SET LOCAL request.jwt.claims =
    '{"sub":"11111111-0000-4000-8000-000000000901","email":"s4-options-add-sale@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $$
DECLARE
    invalid_cases integer := 0;
    malformed_date_rejected boolean := false;
BEGIN
    BEGIN
        PERFORM 1 FROM public.sales_customer_options(NULL, 0, 0);
    EXCEPTION WHEN invalid_parameter_value THEN invalid_cases := invalid_cases + 1;
    END;
    BEGIN
        PERFORM 1 FROM public.sales_customer_options(NULL, 101, 0);
    EXCEPTION WHEN invalid_parameter_value THEN invalid_cases := invalid_cases + 1;
    END;
    BEGIN
        PERFORM 1 FROM public.sales_customer_options(NULL, 1, 10001);
    EXCEPTION WHEN invalid_parameter_value THEN invalid_cases := invalid_cases + 1;
    END;
    BEGIN
        PERFORM 1 FROM public.sales_customer_options(pg_catalog.repeat('x', 101), 1, 0);
    EXCEPTION WHEN invalid_parameter_value THEN invalid_cases := invalid_cases + 1;
    END;
    BEGIN
        PERFORM 1 FROM public.sales_employee_options(NULL::date, NULL, 1, 0);
    EXCEPTION WHEN invalid_parameter_value THEN invalid_cases := invalid_cases + 1;
    END;
    BEGIN
        PERFORM 1 FROM public.sales_employee_options('2026-12-01', NULL, NULL, 0);
    EXCEPTION WHEN invalid_parameter_value THEN invalid_cases := invalid_cases + 1;
    END;
    BEGIN
        PERFORM 1 FROM public.sales_employee_options('2026-12-01', NULL, 1, -1);
    EXCEPTION WHEN invalid_parameter_value THEN invalid_cases := invalid_cases + 1;
    END;
    BEGIN
        PERFORM 1 FROM public.sales_employee_options('2026-12-01', pg_catalog.repeat('x', 101), 1, 0);
    EXCEPTION WHEN invalid_parameter_value THEN invalid_cases := invalid_cases + 1;
    END;
    BEGIN
        PERFORM 1 FROM public.sales_employee_options('2026-12-01', NULL, 101, 0);
    EXCEPTION WHEN invalid_parameter_value THEN invalid_cases := invalid_cases + 1;
    END;
    BEGIN
        PERFORM 1 FROM public.sales_employee_options('2026-12-01', NULL, 1, 10001);
    EXCEPTION WHEN invalid_parameter_value THEN invalid_cases := invalid_cases + 1;
    END;
    BEGIN
        EXECUTE $sql$SELECT 1 FROM public.sales_employee_options('2026-02-30'::date)$sql$;
    EXCEPTION WHEN datetime_field_overflow THEN malformed_date_rejected := true;
    END;
    PERFORM pg_temp.check_sales_option(
        13,
        'Invalid date, search length, and page bounds are rejected',
        invalid_cases = 10 AND malformed_date_rejected,
        pg_catalog.format('invalid-argument cases=%s malformed-date-rejected=%s', invalid_cases, malformed_date_rejected)
    );
END
$$;
RESET ROLE;

SELECT id, name, ok, detail
FROM pg_temp._s4_dev_01_option_results
ORDER BY id;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_temp._s4_dev_01_option_results WHERE NOT ok) THEN
        RAISE EXCEPTION 'S4-DEV-01 Sales option lookup tests failed.';
    END IF;
END
$$;

ROLLBACK;
