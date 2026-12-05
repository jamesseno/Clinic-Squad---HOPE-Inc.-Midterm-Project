-- S4-DEV-02: run on a disposable PostgreSQL database after base, DB06, #45, #48, #54 and seed.
BEGIN;

DO $$
BEGIN
    IF pg_catalog.to_regprocedure('public.add_sale_detail(character varying,character varying,numeric)') IS NULL
       OR pg_catalog.to_regprocedure('public.edit_sale_detail(character varying,character varying,character varying,numeric)') IS NULL
       OR pg_catalog.to_regprocedure('public.delete_sale_detail(character varying,character varying)') IS NULL
       OR pg_catalog.to_regprocedure('public.sales_detail_page(character varying)') IS NULL
       OR pg_catalog.to_regprocedure('public.sales_detail_page_with_amounts(character varying)') IS NULL
       OR pg_catalog.to_regprocedure('public.sales_detail_product_options(character varying,text,character varying,integer,integer)') IS NULL THEN
        RAISE EXCEPTION 'Sales detail RPC regression: required read or mutation RPC is missing.';
    END IF;
END;
$$;

CREATE TEMP TABLE _s4_dev_02_results (
    id integer PRIMARY KEY,
    test_name text NOT NULL,
    ok boolean NOT NULL,
    detail text NOT NULL
);

CREATE OR REPLACE FUNCTION pg_temp.check_sale_detail(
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
    INSERT INTO pg_temp._s4_dev_02_results (id, test_name, ok, detail)
    VALUES (p_id, p_name, p_ok, p_detail)
    ON CONFLICT (id) DO UPDATE
       SET test_name = EXCLUDED.test_name, ok = EXCLUDED.ok, detail = EXCLUDED.detail;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.check_sale_detail(integer, text, boolean, text)
    TO authenticated;

INSERT INTO auth.users (id, email)
VALUES
    ('55555555-0000-4000-8000-000000000931', 's4-detail-add@hope.example'),
    ('55555555-0000-4000-8000-000000000932', 's4-detail-edit@hope.example'),
    ('55555555-0000-4000-8000-000000000933', 's4-detail-delete@hope.example'),
    ('55555555-0000-4000-8000-000000000934', 's4-detail-denied@hope.example'),
    ('55555555-0000-4000-8000-000000000935', 's4-detail-fixture@hope.example'),
    ('55555555-0000-4000-8000-000000000936', 's4-detail-view@hope.example')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status, is_blocked)
SELECT v.id, v.email, 'Sales', 'Detail', r.role_id, 'active', false
FROM (VALUES
    ('55555555-0000-4000-8000-000000000931'::uuid, 's4-detail-add@hope.example'),
    ('55555555-0000-4000-8000-000000000932'::uuid, 's4-detail-edit@hope.example'),
    ('55555555-0000-4000-8000-000000000933'::uuid, 's4-detail-delete@hope.example'),
    ('55555555-0000-4000-8000-000000000934'::uuid, 's4-detail-denied@hope.example'),
    ('55555555-0000-4000-8000-000000000936'::uuid, 's4-detail-view@hope.example')
) AS v(id, email)
CROSS JOIN public.app_role AS r
WHERE r.role_code = 'user'
ON CONFLICT (id) DO UPDATE
SET role_id = EXCLUDED.role_id, account_status = 'active', is_blocked = false;

INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status, is_blocked)
SELECT '55555555-0000-4000-8000-000000000935'::uuid,
       's4-detail-fixture@hope.example', 'Sales', 'Fixture', r.role_id, 'active', false
FROM public.app_role AS r
WHERE r.role_code = 'admin'
ON CONFLICT (id) DO UPDATE
SET role_id = EXCLUDED.role_id, account_status = 'active', is_blocked = false;

INSERT INTO public.user_permission (user_id, right_id)
SELECT v.user_id, rc.right_id
FROM (VALUES
    ('55555555-0000-4000-8000-000000000931'::uuid, 'add_sale_detail'),
    ('55555555-0000-4000-8000-000000000932'::uuid, 'edit_sale_detail'),
    ('55555555-0000-4000-8000-000000000933'::uuid, 'delete_sale_detail'),
    ('55555555-0000-4000-8000-000000000936'::uuid, 'view_sale_detail'),
    ('55555555-0000-4000-8000-000000000935'::uuid, 'add_sale'),
    ('55555555-0000-4000-8000-000000000935'::uuid, 'delete_sale')
) AS v(user_id, right_code)
JOIN public.rights_catalog AS rc ON rc.right_code = v.right_code AND rc.is_active
ON CONFLICT (user_id, right_id) DO UPDATE
SET is_deleted = false, deleted_at = NULL;

SET LOCAL request.jwt.claims =
    '{"sub":"55555555-0000-4000-8000-000000000935","email":"s4-detail-fixture@hope.example","role":"authenticated"}';
SET LOCAL app.username = '';

INSERT INTO public.product (prodcode, description, unit) VALUES
    ('P02001', 'S4 detail eligible price', 'ea'),
    ('P02002', 'S4 detail missing price', 'ea'),
    ('P02003', 'S4 detail replacement', 'ea'),
    ('P02004', 'S4 detail zero quantity', 'ea'),
    ('P02005', 'S4 detail re-add candidate', 'ea'),
    ('P02006', 'S4 detail missing price option', 'ea');

INSERT INTO public.pricehist (prodcode, effdate, unitprice) VALUES
    ('P02001', '2026-03-01', 10.25),
    ('P02003', '2026-03-01', 2.50),
    ('P02004', '2026-03-01', 1.00),
    ('P02005', '2026-03-01', 5.00);

INSERT INTO public.sales (transno, salesdate, custno, empno)
VALUES ('TR020001', '2026-03-15', 'C0001', '00005'),
       ('TR020002', '2026-03-15', 'C0001', '00005');

SET LOCAL ROLE authenticated;

SELECT pg_temp.check_sale_detail(
    1,
    'only authenticated can execute the fixed-path mutation RPCs and API roles cannot directly access SalesDetail',
    has_function_privilege('authenticated', 'public.add_sale_detail(character varying,character varying,numeric)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.edit_sale_detail(character varying,character varying,character varying,numeric)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.delete_sale_detail(character varying,character varying)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.sales_detail_page(character varying)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.sales_detail_page_with_amounts(character varying)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.sales_detail_product_options(character varying,text,character varying,integer,integer)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.add_sale_detail(character varying,character varying,numeric)', 'EXECUTE')
    AND NOT has_function_privilege('service_role', 'public.add_sale_detail(character varying,character varying,numeric)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.sales_detail_page(character varying)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.sales_detail_page_with_amounts(character varying)', 'EXECUTE')
    AND NOT has_function_privilege('service_role', 'public.sales_detail_page_with_amounts(character varying)', 'EXECUTE')
    AND NOT has_function_privilege('service_role', 'public.sales_detail_product_options(character varying,text,character varying,integer,integer)', 'EXECUTE')
    AND NOT EXISTS (
        SELECT 1 FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS roles(role_name)
        WHERE has_table_privilege(roles.role_name, 'public.salesdetail', 'SELECT')
           OR has_table_privilege(roles.role_name, 'public.salesdetail', 'INSERT')
           OR has_table_privilege(roles.role_name, 'public.salesdetail', 'UPDATE')
           OR has_table_privilege(roles.role_name, 'public.salesdetail', 'DELETE')
           OR has_table_privilege(roles.role_name, 'public.salesdetail', 'TRUNCATE')
    )
    AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_attribute AS a
        CROSS JOIN (VALUES ('anon'), ('authenticated'), ('service_role')) AS roles(role_name)
        WHERE a.attrelid = 'public.salesdetail'::regclass
          AND a.attnum > 0
          AND NOT a.attisdropped
          AND (
              has_column_privilege(roles.role_name, 'public.salesdetail', a.attname, 'SELECT')
              OR has_column_privilege(roles.role_name, 'public.salesdetail', a.attname, 'INSERT')
              OR has_column_privilege(roles.role_name, 'public.salesdetail', a.attname, 'UPDATE')
              OR has_column_privilege(roles.role_name, 'public.salesdetail', a.attname, 'REFERENCES')
          )
    )
    AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_proc AS p
        WHERE p.oid IN (
            'public.add_sale_detail(character varying,character varying,numeric)'::regprocedure,
            'public.edit_sale_detail(character varying,character varying,character varying,numeric)'::regprocedure,
            'public.delete_sale_detail(character varying,character varying)'::regprocedure,
            'public.sales_detail_page(character varying)'::regprocedure,
            'public.sales_detail_page_with_amounts(character varying)'::regprocedure,
            'public.sales_detail_product_options(character varying,text,character varying,integer,integer)'::regprocedure
        )
          AND (NOT p.prosecdef OR NOT COALESCE(p.proconfig, ARRAY[]::text[]) @> ARRAY['search_path=""']::text[])
    )
    AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_proc AS p
        CROSS JOIN LATERAL pg_catalog.unnest(p.proargnames) AS column_name(name)
        WHERE p.oid = 'public.sales_detail_page(character varying)'::regprocedure
          AND column_name.name IN ('unit_price', 'line_amount', 'transaction_total')
    )
    AND EXISTS (
        SELECT 1 FROM pg_catalog.pg_trigger AS t
        WHERE t.tgrelid = 'public.salesdetail'::regclass
          AND t.tgname = 'salesdetail_biu_stamp'
          AND t.tgfoid = 'app_private.trg_salesdetail_set_stamp()'::regprocedure
          AND NOT t.tgisinternal
    )
    AND NOT has_function_privilege('authenticated', 'app_private.trg_salesdetail_set_stamp()', 'EXECUTE')
    AND NOT has_function_privilege('service_role', 'app_private.trg_salesdetail_set_stamp()', 'EXECUTE'),
    'The public table is not a Data API path; only narrow authenticated RPCs are executable.'
);

DO $$
DECLARE
    v_denied boolean;
BEGIN
    v_denied := false;
    PERFORM pg_catalog.set_config('request.jwt.claims', '', true);
    BEGIN
        PERFORM 1 FROM public.add_sale_detail('TR020001', 'P02001', 1);
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_sale_detail(2, 'rejects missing auth.uid()', v_denied, 'An authenticated database role still needs a signed-in user.');

    v_denied := false;
    PERFORM pg_catalog.set_config(
        'request.jwt.claims',
        '{"sub":"55555555-0000-4000-8000-000000000934","email":"s4-detail-denied@hope.example","role":"authenticated"}',
        true
    );
    BEGIN
        PERFORM 1 FROM public.add_sale_detail('TR020001', 'P02001', 1);
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_sale_detail(3, 'rejects Add without add_sale_detail', v_denied, 'RPC authorization is independent of the Next.js route.');
END
$$;

SELECT pg_catalog.set_config(
    'request.jwt.claims',
    '{"sub":"55555555-0000-4000-8000-000000000931","email":"s4-detail-add@hope.example","role":"authenticated"}',
    true
);

SELECT * FROM public.add_sale_detail('TR020001', 'P02001', 2.00);
SELECT * FROM public.add_sale_detail('TR020001', 'P02002', 1.00);
SELECT * FROM public.add_sale_detail('TR020001', 'P02003', NULL);
SELECT * FROM public.add_sale_detail('TR020001', 'P02004', 0.00);
RESET ROLE;
SELECT pg_temp.check_sale_detail(
    4,
    'Add accepts NULL and zero quantity and resolves sale-date prices through the shared amount view',
    (SELECT unit_price = 10.25 AND line_amount = 20.50
     FROM public.sales_line_amounts_active
     WHERE transno = 'TR020001' AND prodcode = 'P02001')
    AND (SELECT unit_price IS NULL AND line_amount IS NULL
         FROM public.sales_line_amounts_active
         WHERE transno = 'TR020001' AND prodcode = 'P02002')
    AND (SELECT unit_price = 2.50 AND line_amount IS NULL
         FROM public.sales_line_amounts_active
         WHERE transno = 'TR020001' AND prodcode = 'P02003')
    AND (SELECT unit_price = 1.00 AND line_amount = 0.00
         FROM public.sales_line_amounts_active
         WHERE transno = 'TR020001' AND prodcode = 'P02004')
    AND (SELECT transaction_total IS NULL
         FROM public.sales_transaction_totals_active WHERE transno = 'TR020001')
    AND EXISTS (
        SELECT 1 FROM public.salesdetail
        WHERE transno = 'TR020001' AND prodcode = 'P02001'
          AND stamp LIKE 'ADD s4-detail-add@hope.example %'
    )
    AND EXISTS (
        SELECT 1 FROM public.audit_log
        WHERE table_name = 'salesdetail' AND action = 'ADD'
          AND record_key = 'TR020001|P02001'
          AND action_by = 's4-detail-add@hope.example'
    ),
    'Missing price and NULL quantity remain incomplete; zero is valid and no partial total is returned.'
);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims =
    '{"sub":"55555555-0000-4000-8000-000000000936","email":"s4-detail-view@hope.example","role":"authenticated"}';
SELECT pg_temp.check_sale_detail(
    14,
    'View returns the authorized Sale header and active line items',
    (SELECT count(*) = 4 FROM public.sales_detail_page('TR020001'))
    AND (SELECT bool_and(transno = 'TR020001' AND salesdate = '2026-03-15'
                         AND custno = 'C0001' AND empno = '00005')
         FROM public.sales_detail_page('TR020001'))
    AND (SELECT quantity IS NULL FROM public.sales_detail_page('TR020001') WHERE prodcode = 'P02003'),
    'Only active line identities and quantities are returned by the right-gated reader.'
);

SELECT pg_temp.check_sale_detail(
    21,
    'view_sale_detail exposes sale-date prices and line totals without a payment right',
    (SELECT count(*) = 4 FROM public.sales_detail_page_with_amounts('TR020001'))
    AND (SELECT unit_price = 10.25 AND line_amount = 20.50
         FROM public.sales_detail_page_with_amounts('TR020001') WHERE prodcode = 'P02001')
    AND (SELECT unit_price IS NULL AND line_amount IS NULL
         FROM public.sales_detail_page_with_amounts('TR020001') WHERE prodcode = 'P02002')
    AND (SELECT unit_price = 2.50 AND line_amount IS NULL
         FROM public.sales_detail_page_with_amounts('TR020001') WHERE prodcode = 'P02003')
    AND (SELECT unit_price = 1.00 AND line_amount = 0.00
         FROM public.sales_detail_page_with_amounts('TR020001') WHERE prodcode = 'P02004')
    AND (SELECT transaction_total IS NULL
         FROM public.sales_detail_page_with_amounts('TR020001') LIMIT 1),
    'User-view amounts follow Guide §3.6; incomplete active lines still suppress the transaction total.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"55555555-0000-4000-8000-000000000931","email":"s4-detail-add@hope.example","role":"authenticated"}';
SELECT pg_temp.check_sale_detail(
    15,
    'Add Product options omit used codes and keep active products with no eligible price selectable',
    EXISTS (SELECT 1 FROM public.sales_detail_product_options('TR020001') WHERE prodcode = 'P02005')
    AND EXISTS (SELECT 1 FROM public.sales_detail_product_options('TR020001') WHERE prodcode = 'P02006')
    AND NOT EXISTS (SELECT 1 FROM public.sales_detail_product_options('TR020001') WHERE prodcode IN ('P02001', 'P02002', 'P02003', 'P02004')),
    'The composite key blocks duplicate and tombstoned lines; a missing price does not block an incomplete active line.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"55555555-0000-4000-8000-000000000932","email":"s4-detail-edit@hope.example","role":"authenticated"}';
SELECT pg_temp.check_sale_detail(
    17,
    'Edit Product options include the current code and unused active Products only',
    EXISTS (SELECT 1 FROM public.sales_detail_product_options('TR020001', NULL, 'P02001') WHERE prodcode = 'P02001')
    AND EXISTS (SELECT 1 FROM public.sales_detail_product_options('TR020001', NULL, 'P02001') WHERE prodcode = 'P02005')
    AND EXISTS (SELECT 1 FROM public.sales_detail_product_options('TR020001', NULL, 'P02001') WHERE prodcode = 'P02006')
    AND NOT EXISTS (SELECT 1 FROM public.sales_detail_product_options('TR020001', NULL, 'P02001') WHERE prodcode IN ('P02002', 'P02003', 'P02004')),
    'The current line can remain selected while key collisions and tombstoned Products stay unavailable.'
);

DO $$
DECLARE
    v_denied boolean := false;
    v_amount_denied boolean := false;
    v_current_denied boolean := false;
BEGIN
    PERFORM pg_catalog.set_config(
        'request.jwt.claims',
        '{"sub":"55555555-0000-4000-8000-000000000934","email":"s4-detail-denied@hope.example","role":"authenticated"}',
        true
    );
    BEGIN
        PERFORM 1 FROM public.sales_detail_page('TR020001');
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_sale_detail(16, 'View requires view_sale_detail', v_denied, 'Product, quantity, and customer/employee fields do not leak without the view right.');

    BEGIN
        PERFORM 1 FROM public.sales_detail_page_with_amounts('TR020001');
    EXCEPTION WHEN insufficient_privilege THEN
        v_amount_denied := true;
    END;
    PERFORM pg_temp.check_sale_detail(22, 'sale amounts require view_sale_detail', v_amount_denied, 'The financial RPC denies callers without the Sale Detail view right.');

    PERFORM pg_catalog.set_config(
        'request.jwt.claims',
        '{"sub":"55555555-0000-4000-8000-000000000931","email":"s4-detail-add@hope.example","role":"authenticated"}',
        true
    );
    BEGIN
        PERFORM 1 FROM public.sales_detail_product_options('TR020001', NULL, 'P02001');
    EXCEPTION WHEN insufficient_privilege THEN
        v_current_denied := true;
    END;
    PERFORM pg_temp.check_sale_detail(18, 'current Product options require edit_sale_detail', v_current_denied, 'Add callers cannot inspect an existing detail line.');
END
$$;
RESET ROLE;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims =
    '{"sub":"55555555-0000-4000-8000-000000000931","email":"s4-detail-add@hope.example","role":"authenticated"}';
DO $$
DECLARE
    v_denied boolean := false;
    v_precision_denied boolean := false;
    v_range_denied boolean := false;
BEGIN
    BEGIN
        PERFORM 1 FROM public.add_sale_detail('TR020001', 'P02004', -1);
    EXCEPTION WHEN invalid_parameter_value THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_sale_detail(5, 'rejects a negative quantity at the database boundary', v_denied, 'The route is not the only quantity validator.');

    BEGIN
        PERFORM 1 FROM public.add_sale_detail('TR020001', 'P02005', 1.234);
    EXCEPTION WHEN invalid_parameter_value THEN
        v_precision_denied := true;
    END;
    PERFORM pg_temp.check_sale_detail(19, 'rejects quantity precision beyond the column scale', v_precision_denied, 'The RPC does not rely on column rounding.');

    BEGIN
        PERFORM 1 FROM public.add_sale_detail('TR020001', 'P02005', 100000000);
    EXCEPTION WHEN invalid_parameter_value THEN
        v_range_denied := true;
    END;
    PERFORM pg_temp.check_sale_detail(20, 'rejects quantity beyond numeric(10,2)', v_range_denied, 'The RPC rejects out-of-range quantities before insert.');
END
$$;

SET LOCAL request.jwt.claims =
    '{"sub":"55555555-0000-4000-8000-000000000932","email":"s4-detail-edit@hope.example","role":"authenticated"}';
SELECT * FROM public.edit_sale_detail('TR020001', 'P02001', 'P02005', 3.00);
RESET ROLE;
SELECT pg_temp.check_sale_detail(
    6,
    'Edit changes Product and Quantity under edit_sale_detail',
    EXISTS (SELECT 1 FROM public.salesdetail
            WHERE transno = 'TR020001' AND prodcode = 'P02005' AND quantity = 3.00 AND NOT is_deleted
              AND stamp LIKE 'EDIT s4-detail-edit@hope.example %')
    AND NOT EXISTS (SELECT 1 FROM public.salesdetail
                    WHERE transno = 'TR020001' AND prodcode = 'P02001' AND NOT is_deleted),
    'Product replacement and quantity are one atomic detail edit.'
);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims =
    '{"sub":"55555555-0000-4000-8000-000000000931","email":"s4-detail-add@hope.example","role":"authenticated"}';
DO $$
DECLARE
    v_denied boolean := false;
    v_conflict boolean := false;
BEGIN
    BEGIN
        PERFORM 1 FROM public.edit_sale_detail('TR020001', 'P02005', 'P02002', 1);
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_sale_detail(7, 'Add does not imply Edit', v_denied, 'Each detail write checks its own right.');

    PERFORM pg_catalog.set_config(
        'request.jwt.claims',
        '{"sub":"55555555-0000-4000-8000-000000000932","email":"s4-detail-edit@hope.example","role":"authenticated"}',
        true
    );
    BEGIN
        PERFORM 1 FROM public.edit_sale_detail('TR020001', 'P02005', 'P02004', 1);
    EXCEPTION WHEN unique_violation THEN
        v_conflict := true;
    END;
    PERFORM pg_temp.check_sale_detail(8, 'rejects Product replacement onto an existing detail key', v_conflict, 'The Sale/Product composite key remains unique.');
END
$$;

SET LOCAL request.jwt.claims =
    '{"sub":"55555555-0000-4000-8000-000000000933","email":"s4-detail-delete@hope.example","role":"authenticated"}';
SELECT * FROM public.delete_sale_detail('TR020001', 'P02002');
RESET ROLE;
SELECT pg_temp.check_sale_detail(
    9,
    'Delete soft-deletes a line and preserves its historical row',
    EXISTS (SELECT 1 FROM public.salesdetail WHERE transno = 'TR020001' AND prodcode = 'P02002' AND is_deleted)
    AND EXISTS (SELECT 1 FROM public.salesdetail
                WHERE transno = 'TR020001' AND prodcode = 'P02002'
                  AND stamp LIKE 'DELETE s4-detail-delete@hope.example %')
    AND EXISTS (SELECT 1 FROM public.audit_log
                WHERE table_name = 'salesdetail' AND action = 'DELETE'
                  AND record_key = 'TR020001|P02002'
                  AND action_by = 's4-detail-delete@hope.example')
    AND NOT EXISTS (SELECT 1 FROM public.sales_line_amounts_active WHERE transno = 'TR020001' AND prodcode = 'P02002'),
    'The row remains auditable but no longer contributes to Sales totals.'
);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims =
    '{"sub":"55555555-0000-4000-8000-000000000932","email":"s4-detail-edit@hope.example","role":"authenticated"}';
DO $$
DECLARE
    v_denied boolean := false;
    v_duplicate boolean := false;
BEGIN
    BEGIN
        PERFORM 1 FROM public.delete_sale_detail('TR020001', 'P02005');
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_sale_detail(10, 'Delete requires delete_sale_detail', v_denied, 'Edit does not imply Delete.');

    PERFORM pg_catalog.set_config(
        'request.jwt.claims',
        '{"sub":"55555555-0000-4000-8000-000000000931","email":"s4-detail-add@hope.example","role":"authenticated"}',
        true
    );
    BEGIN
        PERFORM 1 FROM public.add_sale_detail('TR020001', 'P02002', 1);
    EXCEPTION WHEN unique_violation THEN
        v_duplicate := true;
    END;
    PERFORM pg_temp.check_sale_detail(11, 'cannot re-add a previously soft-deleted Product without a restore right', v_duplicate, 'The composite key and absent detail-restore right keep the tombstone intact.');
END
$$;

SET LOCAL request.jwt.claims =
    '{"sub":"55555555-0000-4000-8000-000000000933","email":"s4-detail-delete@hope.example","role":"authenticated"}';
SELECT * FROM public.delete_sale_detail('TR020001', 'P02003');
SELECT * FROM public.delete_sale_detail('TR020001', 'P02004');
SELECT * FROM public.delete_sale_detail('TR020001', 'P02005');
RESET ROLE;
SELECT pg_temp.check_sale_detail(
    12,
    'an empty active Sale returns a zero total after its last detail is removed',
    (SELECT transaction_total = 0.00
     FROM public.sales_transaction_totals_active WHERE transno = 'TR020001'),
    'Line deletion updates the calculated total without a stored amount.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"55555555-0000-4000-8000-000000000935","email":"s4-detail-fixture@hope.example","role":"authenticated"}';
UPDATE public.sales SET is_deleted = true WHERE transno = 'TR020001';
UPDATE public.product SET is_deleted = true WHERE prodcode = 'P02002';

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims =
    '{"sub":"55555555-0000-4000-8000-000000000931","email":"s4-detail-add@hope.example","role":"authenticated"}';
DO $$
DECLARE
    v_deleted_sale boolean := false;
    v_deleted_product boolean := false;
BEGIN
    BEGIN
        PERFORM 1 FROM public.add_sale_detail('TR020001', 'P02004', 1);
    EXCEPTION WHEN no_data_found THEN
        v_deleted_sale := true;
    END;
    BEGIN
        PERFORM 1 FROM public.add_sale_detail('TR020002', 'P02002', 1);
    EXCEPTION WHEN foreign_key_violation THEN
        v_deleted_product := true;
    END;
    PERFORM pg_temp.check_sale_detail(13, 'rejects deleted Sale and Product parents', v_deleted_sale AND v_deleted_product, 'Active detail rows cannot be attached to soft-deleted parents.');
END
$$;

RESET ROLE;
SELECT id, test_name, ok, detail FROM pg_temp._s4_dev_02_results ORDER BY id;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_temp._s4_dev_02_results WHERE NOT ok)
       OR (SELECT count(*) FROM pg_temp._s4_dev_02_results) <> 22 THEN
        RAISE EXCEPTION 'S4-DEV-02 Sales Detail regression tests failed.';
    END IF;
END
$$;
ROLLBACK;
