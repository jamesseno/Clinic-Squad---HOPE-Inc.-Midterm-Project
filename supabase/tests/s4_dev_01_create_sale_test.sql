-- DISPOSABLE-ONLY: nextval is not rolled back. Use a fresh local database named
-- s4_dev01_disposable over a Unix socket; ROLLBACK removes fixtures, not sequence use.
-- Run after main/seed, HR, DB06 audit/parent guards, and the Sales migrations.
-- Fresh path: set s4_dev01.sequence_test_mode=fresh; no upgrade no-rewind check runs.
-- Upgrade path: capture last_value:is_called before migration and pass it as
-- s4_dev01.expected_sequence_state with s4_dev01.sequence_test_mode=upgrade.

DO $$
DECLARE
    v_mode text := NULLIF(pg_catalog.current_setting('s4_dev01.sequence_test_mode', true), '');
    v_expected text := NULLIF(pg_catalog.current_setting('s4_dev01.expected_sequence_state', true), '');
BEGIN
    IF pg_catalog.current_database() <> 's4_dev01_disposable'
       OR pg_catalog.inet_server_addr() IS NOT NULL THEN
        RAISE EXCEPTION 'Sales RPC tests require the dedicated local disposable database.';
    END IF;

    IF v_mode = 'fresh' THEN
        IF v_expected IS NOT NULL THEN
            RAISE EXCEPTION 'Fresh sequence mode must not provide an upgrade-state sentinel.';
        END IF;
        RAISE NOTICE 'Fresh sequence mode: upgrade no-rewind assertion is not run.';
    ELSIF v_mode = 'upgrade' THEN
        IF v_expected IS NULL OR v_expected !~ '^[0-9]{1,6}:(true|false)$' THEN
            RAISE EXCEPTION 'Upgrade mode requires s4_dev01.expected_sequence_state=<last_value>:<true|false> captured before migration.';
        END IF;
    ELSE
        RAISE EXCEPTION 'Set s4_dev01.sequence_test_mode to fresh or upgrade; upgrade mode requires a pre-migration state sentinel.';
    END IF;
END
$$;

BEGIN;

CREATE TEMP TABLE _s4_dev_01_sale_results (
    id integer PRIMARY KEY,
    name text NOT NULL,
    ok boolean NOT NULL,
    detail text NOT NULL
);

CREATE OR REPLACE FUNCTION pg_temp.check_create_sale(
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
    INSERT INTO pg_temp._s4_dev_01_sale_results (id, name, ok, detail)
    VALUES (p_id, p_name, p_ok, p_detail)
    ON CONFLICT (id) DO UPDATE
    SET name = EXCLUDED.name,
        ok = EXCLUDED.ok,
        detail = EXCLUDED.detail;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.check_create_sale(integer, text, boolean, text)
    TO anon, authenticated, service_role;

INSERT INTO auth.users (id, email) VALUES
    ('22222222-0000-4000-8000-000000000901', 's4-create-sale@hope.example'),
    ('22222222-0000-4000-8000-000000000902', 's4-create-no-right@hope.example'),
    ('22222222-0000-4000-8000-000000000903', 's4-create-blocked@hope.example'),
    ('22222222-0000-4000-8000-000000000904', 's4-create-fixture@hope.example'),
    ('22222222-0000-4000-8000-000000000905', 's4-create-inactive@hope.example')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_user (
    id, email, first_name, last_name, role_id, account_status, is_blocked
)
SELECT v.id, v.email, v.first_name, v.last_name, r.role_id, v.account_status, v.is_blocked
FROM (
    VALUES
      ('22222222-0000-4000-8000-000000000901'::uuid, 's4-create-sale@hope.example', 'Sale', 'Creator', 'user', 'active', false),
      ('22222222-0000-4000-8000-000000000902'::uuid, 's4-create-no-right@hope.example', 'No', 'Right', 'user', 'active', false),
      ('22222222-0000-4000-8000-000000000903'::uuid, 's4-create-blocked@hope.example', 'Blocked', 'Creator', 'user', 'active', true),
      ('22222222-0000-4000-8000-000000000904'::uuid, 's4-create-fixture@hope.example', 'Fixture', 'Writer', 'superadmin', 'active', false),
      ('22222222-0000-4000-8000-000000000905'::uuid, 's4-create-inactive@hope.example', 'Inactive', 'Creator', 'user', 'pending', false)
) AS v(id, email, first_name, last_name, role_code, account_status, is_blocked)
JOIN public.app_role AS r ON r.role_code = v.role_code
ON CONFLICT (id) DO UPDATE
SET role_id = EXCLUDED.role_id,
    account_status = EXCLUDED.account_status,
    is_blocked = EXCLUDED.is_blocked;

INSERT INTO public.user_permission (user_id, right_id)
SELECT v.user_id, rc.right_id
FROM (
    VALUES
      ('22222222-0000-4000-8000-000000000901'::uuid),
      ('22222222-0000-4000-8000-000000000903'::uuid),
      ('22222222-0000-4000-8000-000000000905'::uuid)
) AS v(user_id)
JOIN public.rights_catalog AS rc ON rc.right_code = 'add_sale' AND rc.is_active
ON CONFLICT (user_id, right_id) DO UPDATE
SET is_deleted = false,
    deleted_at = NULL;

SET LOCAL request.jwt.claims =
    '{"sub":"22222222-0000-4000-8000-000000000904","email":"s4-create-fixture@hope.example","role":"authenticated"}';
INSERT INTO public.customer (custno, custname, address, payterm)
VALUES
    ('C9921', 'Create First', 'Synthetic fixture', 'COD'),
    ('C9922', 'Delete First', 'Synthetic fixture', 'COD'),
    ('C9923', 'Employee Race', 'Synthetic fixture', 'COD'),
    ('C9924', 'Date Boundary', 'Synthetic fixture', 'COD');
INSERT INTO public.employee (
    empno, lastname, firstname, gender, birthdate, hiredate, sepdate
)
VALUES
    ('E9921', 'Create', 'First', 'F', NULL, '2010-01-01', NULL),
    ('E9922', 'Delete', 'Customer Race', 'F', NULL, '2010-01-01', NULL),
    ('E9923', 'Delete', 'Employee First', 'F', NULL, '2010-01-01', NULL),
    ('E9924', 'Hire', 'On Sale Date', 'F', NULL, '2026-12-01', NULL),
    ('E9925', 'Future', 'Hire', 'F', NULL, '2026-12-02', NULL),
    ('E9926', 'Separated', 'On Sale Date', 'F', NULL, '2010-01-01', '2026-12-01'),
    ('E9927', 'Separated', 'After Sale Date', 'F', NULL, '2010-01-01', '2026-12-02'),
    ('E9928', 'Missing', 'Hire Date', 'F', NULL, NULL, NULL),
    ('E9929', 'Deleted', 'Employee', 'F', NULL, '2010-01-01', NULL);
UPDATE public.customer SET is_deleted = true WHERE custno = 'C9922';
UPDATE public.employee SET is_deleted = true WHERE empno IN ('E9923', 'E9929');

SELECT pg_temp.check_create_sale(
    1,
    'create_sale returns only transno and is a fixed-path definer function',
    (
        SELECT p.prosecdef
           AND COALESCE(p.proconfig, ARRAY[]::text[]) @> ARRAY['search_path=""']::text[]
           AND p.proargnames = ARRAY['p_salesdate', 'p_custno', 'p_empno', 'transno']::text[]
        FROM pg_catalog.pg_proc AS p
        WHERE p.oid = 'public.create_sale(date,character varying,character varying)'::regprocedure
    ),
    'The RPC has no caller-supplied transaction number and returns no other fields.'
);
SELECT pg_temp.check_create_sale(
    2,
    'create_sale is authenticated-only and roles have no direct Sales DML',
    has_function_privilege('authenticated', 'public.create_sale(date,character varying,character varying)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.create_sale(date,character varying,character varying)', 'EXECUTE')
    AND NOT has_function_privilege('service_role', 'public.create_sale(date,character varying,character varying)', 'EXECUTE')
    AND NOT EXISTS (
        SELECT 1
        FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS roles(role_name)
        WHERE has_table_privilege(roles.role_name, 'public.sales', 'INSERT')
           OR has_table_privilege(roles.role_name, 'public.sales', 'UPDATE')
           OR has_table_privilege(roles.role_name, 'public.sales', 'DELETE')
           OR has_table_privilege(roles.role_name, 'public.sales', 'TRUNCATE')
    )
    AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_attribute AS a
        CROSS JOIN (VALUES ('anon'), ('authenticated'), ('service_role')) AS roles(role_name)
        WHERE a.attrelid = 'public.sales'::regclass
          AND a.attnum > 0
          AND NOT a.attisdropped
          AND (
              has_column_privilege(roles.role_name, 'public.sales', a.attname, 'INSERT')
              OR has_column_privilege(roles.role_name, 'public.sales', a.attname, 'UPDATE')
          )
    )
    AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_class AS c,
             LATERAL pg_catalog.aclexplode(
                 COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))
             ) AS acl
        WHERE c.oid = 'public.sales'::regclass
          AND acl.grantee = 0
          AND acl.privilege_type IN ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')
    )
    AND NOT EXISTS (
        SELECT 1
        FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS roles(role_name)
        WHERE has_sequence_privilege(roles.role_name, 'public.sales_transno_seq', 'USAGE')
           OR has_sequence_privilege(roles.role_name, 'public.sales_transno_seq', 'SELECT')
           OR has_sequence_privilege(roles.role_name, 'public.sales_transno_seq', 'UPDATE')
    )
    AND NOT has_table_privilege('authenticated', 'public.audit_log', 'INSERT')
    AND NOT has_table_privilege('authenticated', 'public.audit_log', 'UPDATE')
    AND NOT has_table_privilege('authenticated', 'public.audit_log', 'DELETE')
    AND NOT has_table_privilege('authenticated', 'public.audit_log', 'TRUNCATE')
    AND NOT has_table_privilege('service_role', 'public.audit_log', 'INSERT'),
    'The writer is the authenticated RPC; application roles cannot write Sales directly or mutate audit_log.'
);
SELECT pg_temp.check_create_sale(
    3,
    'transno sequence has canonical bounds without rewinding its prior state',
    EXISTS (
        SELECT 1
        FROM pg_catalog.pg_sequence AS q
        WHERE seqrelid = 'public.sales_transno_seq'::regclass
          AND seqstart = 1
          AND seqincrement = 1
          AND seqmin = 1
          AND seqmax = 999999
          AND NOT seqcycle
    )
    AND (SELECT last_value <= 999999 FROM public.sales_transno_seq),
    'Sequence starts at one, increments by one, is bounded, and cannot wrap.'
);
-- Keep this upgrade-path check before the first create_sale/nextval call below.
DO $$
DECLARE
    v_expected text;
    v_current text;
BEGIN
    IF pg_catalog.current_setting('s4_dev01.sequence_test_mode', true) = 'upgrade' THEN
        v_expected := pg_catalog.current_setting('s4_dev01.expected_sequence_state');
        SELECT last_value::text || ':' || CASE WHEN is_called THEN 'true' ELSE 'false' END
          INTO v_current
          FROM public.sales_transno_seq;
        IF v_current IS DISTINCT FROM v_expected THEN
            RAISE EXCEPTION 'Upgrade no-rewind sentinel mismatch before transaction-number allocation: expected %, current %.',
                v_expected, v_current;
        END IF;
        PERFORM pg_temp.check_create_sale(
            17,
            'existing-sequence upgrade preserves the captured pre-migration state',
            true,
            pg_catalog.format('expected=%s current=%s', v_expected, v_current)
        );
    END IF;
END
$$;
SELECT pg_temp.check_create_sale(
    4,
    'app_private sales audit insert uses the JWT UID and is not directly executable',
    EXISTS (
        SELECT 1 FROM pg_catalog.pg_proc AS p
        WHERE p.oid = 'app_private.trg_sales_insert_audit()'::regprocedure
          AND p.prosecdef
          AND COALESCE(p.proconfig, ARRAY[]::text[]) @> ARRAY['search_path=""']::text[]
    )
    AND NOT has_function_privilege('authenticated', 'app_private.trg_sales_insert_audit()', 'EXECUTE')
    AND NOT has_function_privilege('service_role', 'app_private.trg_sales_insert_audit()', 'EXECUTE')
    AND EXISTS (
        SELECT 1 FROM pg_catalog.pg_trigger AS t
        WHERE t.tgrelid = 'public.sales'::regclass
          AND t.tgname = 'sales_ai_audit'
          AND NOT t.tgisinternal
    )
    AND EXISTS (
        SELECT 1 FROM pg_catalog.pg_trigger AS t
        WHERE t.tgrelid = 'public.sales'::regclass
          AND t.tgname = 'sales_au_audit'
          AND NOT t.tgisinternal
    )
    AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_trigger AS t
        WHERE t.tgrelid = 'public.sales'::regclass
          AND t.tgname = 'sales_aiu_audit'
          AND NOT t.tgisinternal
    ),
    'Sales INSERT uses its UID audit trigger; Sales UPDATE retains DB06 generic audit.'
);

SELECT pg_catalog.set_config(
    's4_dev01.transno_max_before',
    COALESCE(
        (SELECT max(pg_catalog.substr(s.transno, 3)::bigint)::text
         FROM public.sales AS s
         WHERE s.transno ~ '^TR[0-9]{6}$'),
        '0'
    ),
    true
);
SELECT pg_catalog.set_config(
    's4_dev01.sequence_next_before',
    (SELECT (last_value + CASE WHEN is_called THEN 1 ELSE 0 END)::text
     FROM public.sales_transno_seq),
    true
);
SET LOCAL request.jwt.claims =
    '{"sub":"22222222-0000-4000-8000-000000000901","email":"s4-create-sale@hope.example","role":"authenticated"}';
SET LOCAL app.username = 'spoofed.audit.actor';
SET LOCAL ROLE authenticated;
DO $$
DECLARE
    v_transno varchar;
BEGIN
    SELECT created.transno
      INTO v_transno
      FROM public.create_sale('2011-01-01', 'C9921', 'E9921') AS created;
    PERFORM set_config('s4_dev01.create_first_transno', v_transno, true);
    PERFORM pg_temp.check_create_sale(
        5,
        'add_sale-only creates a sale above the locked table maximum',
        app_private.has_right('add_sale')
        AND NOT app_private.has_right('add_customer')
        AND NOT app_private.has_right('add_employee')
        AND current_setting('s4_dev01.sequence_next_before')::bigint
              > current_setting('s4_dev01.transno_max_before')::bigint
        AND v_transno = 'TR' || pg_catalog.lpad(
            current_setting('s4_dev01.sequence_next_before'), 6, '0'
        ),
        pg_catalog.format(
            'created=%s expected=%s table_max=%s rights(add_sale/add_customer/add_employee)=%s/%s/%s',
            v_transno,
            'TR' || pg_catalog.lpad(current_setting('s4_dev01.sequence_next_before'), 6, '0'),
            current_setting('s4_dev01.transno_max_before'),
            app_private.has_right('add_sale'),
            app_private.has_right('add_customer'),
            app_private.has_right('add_employee')
        )
    );
END
$$;
RESET ROLE;
SET LOCAL app.username = '';
SELECT pg_temp.check_create_sale(
    6,
    'Sales audit has exactly one ADD row attributed to auth.uid',
    (
        SELECT count(*) = 1
        FROM public.audit_log AS a
        WHERE a.table_name = 'sales'
          AND a.action = 'ADD'
          AND a.record_key = current_setting('s4_dev01.create_first_transno')
          AND a.action_by = '22222222-0000-4000-8000-000000000901'
          AND a.old_values IS NULL
    )
    AND (
        SELECT count(*) = 1
        FROM public.sales AS s
        WHERE s.transno = current_setting('s4_dev01.create_first_transno')
          AND s.salesdate = '2011-01-01'
          AND s.custno = 'C9921'
          AND s.empno = 'E9921'
          AND s.stamp LIKE 'ADD s4-create-sale@hope.example %'
          AND NOT s.is_deleted
    ),
    'The app.username spoof is ignored for Sales ADD and exactly one audit row is written.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"22222222-0000-4000-8000-000000000901","email":"s4-create-sale@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $$
DECLARE
    denied boolean := false;
BEGIN
    BEGIN
        INSERT INTO public.sales (transno, salesdate, custno, empno)
        VALUES ('TR999998', '2011-01-01', 'C9921', 'E9921');
    EXCEPTION WHEN insufficient_privilege THEN
        denied := true;
    END;
    PERFORM pg_temp.check_create_sale(
        7,
        'authenticated cannot insert Sales or supply transno directly',
        denied,
        'Direct INSERT is denied; the RPC accepts no transaction-number argument.'
    );
END
$$;
DO $$
DECLARE
    denied boolean := false;
BEGIN
    BEGIN
        INSERT INTO public.audit_log (table_name, action, record_key, old_values, new_values, action_by)
        VALUES ('sales', 'ADD', 'spoofed', NULL, '{}'::jsonb, 'spoofed');
    EXCEPTION WHEN insufficient_privilege THEN
        denied := true;
    END;
    PERFORM pg_temp.check_create_sale(
        8,
        'authenticated cannot insert audit_log rows directly',
        denied,
        'Audit writes occur only through the privileged trigger.'
    );
END
$$;
RESET ROLE;

-- Parent soft-delete first: subsequent creates must see the committed state.
SET LOCAL request.jwt.claims =
    '{"sub":"22222222-0000-4000-8000-000000000904","email":"s4-create-fixture@hope.example","role":"authenticated"}';
-- Fixture setup runs as the database owner; the create attempts below run as authenticated.
UPDATE public.customer SET is_deleted = true WHERE custno = 'C9922';
UPDATE public.employee SET is_deleted = true WHERE empno = 'E9923';
SET LOCAL request.jwt.claims =
    '{"sub":"22222222-0000-4000-8000-000000000901","email":"s4-create-sale@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $$
DECLARE
    customer_denied boolean := false;
    employee_denied boolean := false;
BEGIN
    BEGIN
        PERFORM 1 FROM public.create_sale('2026-12-01', 'C9922', 'E9922');
    EXCEPTION WHEN foreign_key_violation THEN
        customer_denied := true;
    END;
    BEGIN
        PERFORM 1 FROM public.create_sale('2026-12-01', 'C9923', 'E9923');
    EXCEPTION WHEN foreign_key_violation THEN
        employee_denied := true;
    END;
    PERFORM set_config(
        's4_dev01.deleted_parent_denied',
        (customer_denied AND employee_denied)::text,
        true
    );
END
$$;
RESET ROLE;
SELECT pg_temp.check_create_sale(
    9,
    'Deleted customer or employee cannot be used for a Sale',
    current_setting('s4_dev01.deleted_parent_denied') = 'true'
    AND NOT EXISTS (
        SELECT 1 FROM public.sales WHERE custno = 'C9922' OR empno = 'E9923'
    ),
    'A parent soft-delete committed before the RPC prevents the child insert.'
);

-- Sale insert first: DB06 parent guards must reject the later soft-delete.
SET LOCAL request.jwt.claims =
    '{"sub":"22222222-0000-4000-8000-000000000904","email":"s4-create-fixture@hope.example","role":"authenticated"}';
DO $$
DECLARE
    customer_delete_denied boolean := false;
    employee_delete_denied boolean := false;
BEGIN
    BEGIN
        UPDATE public.customer SET is_deleted = true WHERE custno = 'C9921';
    EXCEPTION WHEN raise_exception THEN
        customer_delete_denied := true;
    END;
    BEGIN
        UPDATE public.employee SET is_deleted = true WHERE empno = 'E9921';
    EXCEPTION WHEN raise_exception THEN
        employee_delete_denied := true;
    END;
    PERFORM pg_temp.check_create_sale(
        10,
        'Active Sale prevents later customer or employee soft-delete',
        customer_delete_denied AND employee_delete_denied
        AND EXISTS (SELECT 1 FROM public.customer WHERE custno = 'C9921' AND NOT is_deleted)
        AND EXISTS (SELECT 1 FROM public.employee WHERE empno = 'E9921' AND NOT is_deleted),
        'An active Sale remains valid and both referenced parents remain active.'
    );
END
$$;

SET LOCAL request.jwt.claims =
    '{"sub":"22222222-0000-4000-8000-000000000901","email":"s4-create-sale@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $$
DECLARE
    valid_hiredate boolean := false;
    valid_separation boolean := false;
    rejected integer := 0;
BEGIN
    BEGIN
        PERFORM 1 FROM public.create_sale('2026-12-01', 'C9924', 'E9924');
        valid_hiredate := true;
    END;
    BEGIN
        PERFORM 1 FROM public.create_sale('2026-12-01', 'C9924', 'E9927');
        valid_separation := true;
    END;
    BEGIN
        PERFORM 1 FROM public.create_sale('2026-12-01', 'C9924', 'E9925');
    EXCEPTION WHEN foreign_key_violation THEN rejected := rejected + 1;
    END;
    BEGIN
        PERFORM 1 FROM public.create_sale('2026-12-01', 'C9924', 'E9926');
    EXCEPTION WHEN foreign_key_violation THEN rejected := rejected + 1;
    END;
    BEGIN
        PERFORM 1 FROM public.create_sale('2026-12-01', 'C9924', 'E9928');
    EXCEPTION WHEN foreign_key_violation THEN rejected := rejected + 1;
    END;
    BEGIN
        PERFORM 1 FROM public.create_sale('2026-12-01', 'C9924', 'E9929');
    EXCEPTION WHEN foreign_key_violation THEN rejected := rejected + 1;
    END;
    PERFORM pg_temp.check_create_sale(
        11,
        'Sales Date hire/separation rules are enforced',
        valid_hiredate AND valid_separation AND rejected = 4,
        'Hiredate on the date and separation after it are eligible; future, same-day separated, NULL-hiredate, and deleted employees are rejected.'
    );
END
$$;
DO $$
DECLARE
    missing_date_denied boolean := false;
    missing_customer_denied boolean := false;
    missing_employee_denied boolean := false;
    blank_customer_denied boolean := false;
    overlong_code_denied boolean := false;
    malformed_date_denied boolean := false;
BEGIN
    BEGIN
        PERFORM 1 FROM public.create_sale(NULL::date, 'C9924', 'E9924');
    EXCEPTION WHEN invalid_parameter_value THEN missing_date_denied := true;
    END;
    BEGIN
        PERFORM 1 FROM public.create_sale('2026-12-01', NULL::varchar, 'E9924');
    EXCEPTION WHEN invalid_parameter_value THEN missing_customer_denied := true;
    END;
    BEGIN
        PERFORM 1 FROM public.create_sale('2026-12-01', 'C9924', NULL::varchar);
    EXCEPTION WHEN invalid_parameter_value THEN missing_employee_denied := true;
    END;
    BEGIN
        PERFORM 1 FROM public.create_sale('2026-12-01', '   ', 'E9924');
    EXCEPTION WHEN invalid_parameter_value THEN blank_customer_denied := true;
    END;
    BEGIN
        PERFORM 1 FROM public.create_sale('2026-12-01', 'C9924', 'E992400');
    EXCEPTION WHEN invalid_parameter_value THEN overlong_code_denied := true;
    END;
    BEGIN
        EXECUTE $sql$SELECT 1 FROM public.create_sale('2026-02-30'::date, 'C9924', 'E9924')$sql$;
    EXCEPTION WHEN datetime_field_overflow THEN malformed_date_denied := true;
    END;
    PERFORM pg_temp.check_create_sale(
        12,
        'Missing and malformed required inputs are rejected',
        missing_date_denied AND missing_customer_denied AND missing_employee_denied
        AND blank_customer_denied AND overlong_code_denied AND malformed_date_denied,
        'NULL/blank/overlong required fields raise 22023 and PostgreSQL rejects the invalid calendar date.'
    );
END
$$;
RESET ROLE;

SET LOCAL ROLE authenticated;
DO $$
DECLARE
    no_right_denied boolean := false;
    blocked_denied boolean := false;
    inactive_denied boolean := false;
    no_session_denied boolean := false;
BEGIN
    PERFORM set_config('request.jwt.claims',
        '{"sub":"22222222-0000-4000-8000-000000000902","email":"s4-create-no-right@hope.example","role":"authenticated"}', true);
    BEGIN
        PERFORM 1 FROM public.create_sale('2011-01-01', 'C0001', '00005');
    EXCEPTION WHEN insufficient_privilege THEN no_right_denied := true;
    END;
    PERFORM set_config('request.jwt.claims',
        '{"sub":"22222222-0000-4000-8000-000000000903","email":"s4-create-blocked@hope.example","role":"authenticated"}', true);
    BEGIN
        PERFORM 1 FROM public.create_sale('2011-01-01', 'C0001', '00005');
    EXCEPTION WHEN insufficient_privilege THEN blocked_denied := true;
    END;
    PERFORM set_config('request.jwt.claims',
        '{"sub":"22222222-0000-4000-8000-000000000905","email":"s4-create-inactive@hope.example","role":"authenticated"}', true);
    BEGIN
        PERFORM 1 FROM public.create_sale('2011-01-01', 'C0001', '00005');
    EXCEPTION WHEN insufficient_privilege THEN inactive_denied := true;
    END;
    PERFORM set_config('request.jwt.claims', '{}', true);
    BEGIN
        PERFORM 1 FROM public.create_sale('2011-01-01', 'C0001', '00005');
    EXCEPTION WHEN insufficient_privilege THEN no_session_denied := true;
    END;
    PERFORM pg_temp.check_create_sale(
        13,
        'No-right, inactive, blocked, and unsigned callers are denied',
        no_right_denied AND blocked_denied AND inactive_denied AND no_session_denied,
        'Only an active, unblocked account with effective add_sale and auth.uid can create a Sale.'
    );
END
$$;

RESET ROLE;
SET LOCAL request.jwt.claims = '{}';
SET LOCAL ROLE anon;
DO $$
DECLARE denied boolean := false;
BEGIN
    BEGIN
        PERFORM 1 FROM public.create_sale('2011-01-01', 'C0001', '00005');
    EXCEPTION WHEN insufficient_privilege THEN denied := true;
    END;
    PERFORM pg_temp.check_create_sale(14, 'anon cannot execute create_sale', denied,
        'The create RPC is not exposed to unauthenticated requests.');
END
$$;
RESET ROLE;

-- A failing audit append must roll back the active Sale row as well.
ALTER TABLE public.audit_log
    ADD CONSTRAINT s4_dev01_fail_sales_audit_test
    CHECK (table_name <> 'sales' OR new_values ->> 'salesdate' <> '2099-12-31');
SET LOCAL request.jwt.claims =
    '{"sub":"22222222-0000-4000-8000-000000000901","email":"s4-create-sale@hope.example","role":"authenticated"}';
SET LOCAL app.username = 'spoofed.audit.actor';
SET LOCAL ROLE authenticated;
DO $$
DECLARE audit_failed boolean := false;
BEGIN
    BEGIN
        PERFORM 1 FROM public.create_sale('2099-12-31', 'C9924', 'E9924');
    EXCEPTION WHEN check_violation THEN audit_failed := true;
    END;
    PERFORM pg_temp.check_create_sale(
        15,
        'Audit append failure aborts create_sale',
        audit_failed,
        'The trigger error propagates; no successful result is returned.'
    );
END
$$;
RESET ROLE;
SELECT pg_catalog.set_config(
    's4_dev01.failed_audit_transno',
    'TR' || pg_catalog.lpad((SELECT last_value::text FROM public.sales_transno_seq), 6, '0'),
    true
);
SELECT pg_temp.check_create_sale(
    16,
    'Failed audit leaves no Sale or audit row',
    NOT EXISTS (
        SELECT 1 FROM public.sales WHERE transno = current_setting('s4_dev01.failed_audit_transno')
    )
    AND NOT EXISTS (
        SELECT 1 FROM public.audit_log
        WHERE table_name = 'sales'
          AND record_key = current_setting('s4_dev01.failed_audit_transno')
    ),
    current_setting('s4_dev01.failed_audit_transno')
);

-- service_role bypasses RLS, so these attempts prove the table ACL itself blocks direct DML.
SET LOCAL ROLE service_role;
DO $$
DECLARE
    denied_insert boolean := false;
    denied_update boolean := false;
    denied_delete boolean := false;
    denied_truncate boolean := false;
BEGIN
    BEGIN
        INSERT INTO public.sales (transno, salesdate, custno, empno)
        VALUES ('TR999997', '2011-01-01', 'C0001', '00005');
    EXCEPTION WHEN insufficient_privilege THEN denied_insert := true;
    END;
    BEGIN
        UPDATE public.sales SET salesdate = salesdate WHERE transno = 'TR000001';
    EXCEPTION WHEN insufficient_privilege THEN denied_update := true;
    END;
    BEGIN
        DELETE FROM public.sales WHERE transno = 'TR000001';
    EXCEPTION WHEN insufficient_privilege THEN denied_delete := true;
    WHEN raise_exception THEN denied_delete := false;
    END;
    BEGIN
        EXECUTE 'TRUNCATE TABLE public.sales CASCADE';
    EXCEPTION WHEN insufficient_privilege THEN denied_truncate := true;
    END;
    PERFORM pg_temp.check_create_sale(
        18,
        'service_role cannot directly insert, update, delete, or truncate Sales',
        denied_insert AND denied_update AND denied_delete AND denied_truncate,
        pg_catalog.format('insert=%s update=%s delete=%s truncate=%s',
                          denied_insert, denied_update, denied_delete, denied_truncate)
    );
END
$$;
RESET ROLE;

SELECT id, name, ok, detail
FROM pg_temp._s4_dev_01_sale_results
ORDER BY id;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_temp._s4_dev_01_sale_results WHERE NOT ok) THEN
        RAISE EXCEPTION 'S4-DEV-01 create_sale regression tests failed.';
    END IF;
END
$$;

ROLLBACK;
