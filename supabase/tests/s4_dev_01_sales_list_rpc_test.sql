-- Run in a disposable PostgreSQL 17 database after base, DB06, #45, seed, and Sales migrations.
BEGIN;

DO $$
BEGIN
    IF pg_catalog.to_regprocedure('public.sales_list_page(text,integer,integer)') IS NULL THEN
        RAISE EXCEPTION 'Sales list RPC regression: public.sales_list_page is missing.';
    END IF;
END;
$$;

CREATE TEMP TABLE pg_temp._s4_dev_01_sales_list_results (
    id integer PRIMARY KEY,
    test_name text NOT NULL,
    ok boolean NOT NULL,
    detail text NOT NULL
);

CREATE OR REPLACE FUNCTION pg_temp.check_sales_list(
    p_id integer,
    p_name text,
    p_ok boolean,
    p_detail text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
    INSERT INTO pg_temp._s4_dev_01_sales_list_results (id, test_name, ok, detail)
    VALUES (p_id, p_name, p_ok, p_detail)
    ON CONFLICT (id) DO UPDATE
       SET test_name = EXCLUDED.test_name, ok = EXCLUDED.ok, detail = EXCLUDED.detail;
$$;

INSERT INTO auth.users (id, email)
VALUES
    ('55555555-0000-4000-8000-000000000911', 's4-sales-list@hope.example'),
    ('55555555-0000-4000-8000-000000000912', 's4-sales-list-denied@hope.example')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status, is_blocked)
SELECT u.id, u.email, 'Sales', 'List', r.role_id, 'active', false
FROM auth.users AS u
CROSS JOIN public.app_role AS r
WHERE u.id IN (
    '55555555-0000-4000-8000-000000000911',
    '55555555-0000-4000-8000-000000000912'
)
  AND r.role_code = 'user'
ON CONFLICT (id) DO UPDATE
SET role_id = EXCLUDED.role_id,
    account_status = EXCLUDED.account_status,
    is_blocked = EXCLUDED.is_blocked;

INSERT INTO public.user_permission (user_id, right_id)
SELECT '55555555-0000-4000-8000-000000000911'::uuid, rc.right_id
FROM public.rights_catalog AS rc
WHERE rc.right_code IN ('view_sale_detail', 'add_sale')
ON CONFLICT (user_id, right_id) DO UPDATE
SET is_deleted = false,
    deleted_at = NULL;

SET LOCAL request.jwt.claims =
    '{"sub":"55555555-0000-4000-8000-000000000911","email":"s4-sales-list@hope.example","role":"authenticated"}';
SET LOCAL app.username = '';

INSERT INTO public.sales (transno, salesdate, custno, empno, is_deleted)
VALUES
    ('LST%001', '2026-12-02', 'C0001', '00001', false),
    ('LST_002', '2026-12-03', 'C0001', '00001', false),
    ('LST0003', '2026-12-01', 'C0001', '00001', false),
    ('LSTDEL4', '2026-12-04', 'C0001', '00001', true);

-- Keep the list actor view-only after the owner loads the Sale fixtures.
DELETE FROM public.user_permission AS permission
USING public.rights_catalog AS right_entry
WHERE permission.right_id = right_entry.right_id
  AND permission.user_id = '55555555-0000-4000-8000-000000000911'
  AND right_entry.right_code = 'add_sale';

SET LOCAL ROLE authenticated;

SELECT pg_temp.check_sales_list(
    1,
    'RPC is the only Data API read path for Sales and returns narrow fields',
    (SELECT p.prosecdef
            AND COALESCE(p.proconfig, ARRAY[]::text[]) @> ARRAY['search_path=""']::text[]
            AND p.proargnames = ARRAY[
                'p_search', 'p_limit', 'p_offset',
                'transno', 'salesdate', 'custno', 'empno', 'transaction_total'
            ]::text[]
     FROM pg_catalog.pg_proc AS p
     WHERE p.oid = 'public.sales_list_page(text,integer,integer)'::regprocedure)
    AND has_function_privilege('authenticated', 'public.sales_list_page(text,integer,integer)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.sales_list_page(text,integer,integer)', 'EXECUTE')
    AND NOT has_function_privilege('service_role', 'public.sales_list_page(text,integer,integer)', 'EXECUTE')
    AND NOT has_table_privilege('anon', 'public.sales', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.sales', 'SELECT')
    AND NOT has_table_privilege('service_role', 'public.sales', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.sales_transaction_totals_active', 'SELECT')
    AND NOT EXISTS (
        SELECT 1
        FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) AS actor(role_name)
        CROSS JOIN unnest(ARRAY['public.sales_balance', 'public.sales_by_product']) AS legacy(view_name)
        WHERE has_table_privilege(actor.role_name, legacy.view_name, 'SELECT')
    ),
    'The fixed-path RPC returns only five list fields; API roles cannot bypass its right check with direct SELECT.'
);

DO $$
DECLARE
    v_denied boolean := false;
BEGIN
    PERFORM pg_catalog.set_config('request.jwt.claims', '', true);
    BEGIN
        PERFORM 1 FROM public.sales_list_page(NULL, 50, 0);
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_sales_list(
        2,
        'an authenticated role without a user identity is denied',
        v_denied,
        'The RPC must reject a missing auth.uid() before returning rows.'
    );

    v_denied := false;
    PERFORM pg_catalog.set_config(
        'request.jwt.claims',
        '{"sub":"55555555-0000-4000-8000-000000000912","email":"s4-sales-list-denied@hope.example","role":"authenticated"}',
        true
    );
    BEGIN
        PERFORM 1 FROM public.sales_list_page(NULL, 50, 0);
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_sales_list(
        3,
        'an authenticated user without view_sale_detail is denied',
        v_denied,
        'The RPC must evaluate the persisted right independently of the route.'
    );
END
$$;

SELECT pg_catalog.set_config(
    'request.jwt.claims',
    '{"sub":"55555555-0000-4000-8000-000000000911","email":"s4-sales-list@hope.example","role":"authenticated"}',
    true
);

SELECT pg_temp.check_sales_list(
    4,
    'returns only active header rows and calculated totals',
    (SELECT count(*) = 3 AND bool_and(transaction_total = 0.00)
     FROM public.sales_list_page('LST', 50, 0))
    AND NOT EXISTS (
        SELECT 1 FROM public.sales_list_page('LST', 50, 0) WHERE transno = 'LSTDEL4'
    ),
    pg_catalog.format(
        'rows=%s details=%s',
        (SELECT count(*) FROM public.sales_list_page('LST', 50, 0)),
        (SELECT pg_catalog.string_agg(transno || ':' || COALESCE(transaction_total::text, 'NULL'), ',' ORDER BY transno)
         FROM public.sales_list_page('LST', 50, 0))
    )
);

SELECT pg_temp.check_sales_list(
    5,
    'treats percent and underscore searches literally',
    (SELECT count(*) = 1 AND bool_and(transno = 'LST%001')
     FROM public.sales_list_page('%', 50, 0))
    AND (SELECT count(*) = 1 AND bool_and(transno = 'LST_002')
         FROM public.sales_list_page('_', 50, 0))
    AND (SELECT count(*) = 3 FROM public.sales_list_page('lst', 50, 0)),
    'Search metacharacters are data and cannot broaden the result set.'
);

SELECT pg_temp.check_sales_list(
    6,
    'supports exact dates and valid year-month searches',
    (SELECT count(*) = 1 AND bool_and(transno = 'LST%001')
     FROM public.sales_list_page('2026-12-02', 50, 0))
    AND (SELECT count(*) = 3
         FROM public.sales_list_page('2026-12', 50, 0)),
    'Date search returns matching active sales without including the deleted row.'
);

SELECT pg_temp.check_sales_list(
    7,
    'orders by sales date then transaction number before pagination',
    (SELECT array_agg(transno ORDER BY salesdate DESC, transno ASC) = ARRAY['LST%001', 'LST0003']::varchar[]
     FROM public.sales_list_page('LST', 2, 1)),
    'Offset 1 and limit 2 return the second and third active rows in stable order.'
);

DO $$
DECLARE
    v_denied boolean;
BEGIN
    v_denied := false;
    BEGIN
        PERFORM 1 FROM public.sales_list_page(NULL, 0, 0);
    EXCEPTION WHEN invalid_parameter_value THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_sales_list(8, 'rejects a zero limit', v_denied, 'p_limit must be within the bounded range.');

    v_denied := false;
    BEGIN
        PERFORM 1 FROM public.sales_list_page(NULL, 101, 0);
    EXCEPTION WHEN invalid_parameter_value THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_sales_list(9, 'rejects a limit above 100', v_denied, 'p_limit must be within the bounded range.');

    v_denied := false;
    BEGIN
        PERFORM 1 FROM public.sales_list_page(NULL, 50, 10001);
    EXCEPTION WHEN invalid_parameter_value THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_sales_list(10, 'rejects an excessive offset', v_denied, 'p_offset is capped at 10000.');

    v_denied := false;
    BEGIN
        PERFORM 1 FROM public.sales_list_page(pg_catalog.repeat('x', 101), 50, 0);
    EXCEPTION WHEN invalid_parameter_value THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_sales_list(11, 'rejects an oversized search string', v_denied, 'p_search is capped at 100 characters.');
END
$$;

RESET ROLE;

SELECT id, test_name, ok, detail
FROM pg_temp._s4_dev_01_sales_list_results
ORDER BY id;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_temp._s4_dev_01_sales_list_results WHERE NOT ok) THEN
        RAISE EXCEPTION 'S4-DEV-01 Sales list RPC tests failed.';
    END IF;
END
$$;

ROLLBACK;
