-- S4-DBA-02 issue #49 payment balances.
-- Run after all migrations and supabase/seed.sql, with S4-DBA-01 applied first.
-- Test-user Sales and Payment rights are explicit and rolled back with fixtures.

BEGIN;

CREATE TEMP TABLE pg_temp._s4_dba_02_results (
    id integer PRIMARY KEY,
    test_name text NOT NULL,
    ok boolean NOT NULL,
    detail text NOT NULL
);

CREATE OR REPLACE FUNCTION pg_temp.check_balance(
    p_id integer,
    p_name text,
    p_ok boolean,
    p_detail text
)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO pg_temp._s4_dba_02_results (id, test_name, ok, detail)
    VALUES (p_id, p_name, p_ok, p_detail);
END
$$;

INSERT INTO auth.users (id, email)
VALUES ('cccccccc-0000-4000-8000-000000000098', 's4-dba-02@hope.example')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status, is_blocked)
SELECT 'cccccccc-0000-4000-8000-000000000098'::uuid,
       's4-dba-02@hope.example', 'Sprint', 'Balance', role_id, 'active', false
FROM public.app_role
WHERE role_code = 'admin'
ON CONFLICT (id) DO UPDATE
SET role_id = EXCLUDED.role_id,
    account_status = EXCLUDED.account_status,
    is_blocked = EXCLUDED.is_blocked;

SET LOCAL request.jwt.claims =
    '{"sub":"cccccccc-0000-4000-8000-000000000098","email":"s4-dba-02@hope.example","role":"authenticated"}';

SELECT pg_temp.check_balance(
    12,
    'Payment view and write rights are present in the Sales catalogue',
    (SELECT count(*) = 4 AND bool_and(rc.is_active)
     FROM public.rights_catalog AS rc
     JOIN public.module AS m USING (module_id)
     WHERE m.module_code = 'sales'
       AND rc.right_code = ANY (ARRAY[
           'view_payment', 'add_payment', 'edit_payment', 'delete_payment'
       ]::text[])),
    'The Sales module must expose all four active Payment rights.'
);

SELECT pg_temp.check_balance(
    13,
    'Payment rights default only to Superadmin',
    (SELECT count(*) = 4
     FROM public.role_permission AS rp
     JOIN public.app_role AS r USING (role_id)
     JOIN public.rights_catalog AS rc USING (right_id)
     WHERE r.role_code = 'superadmin'
       AND rc.right_code = ANY (ARRAY[
           'view_payment', 'add_payment', 'edit_payment', 'delete_payment'
       ]::text[]))
    AND NOT EXISTS (
        SELECT 1
        FROM public.role_permission AS rp
        JOIN public.app_role AS r USING (role_id)
        JOIN public.rights_catalog AS rc USING (right_id)
        WHERE r.role_code IN ('admin', 'user')
          AND rc.right_code = ANY (ARRAY[
              'view_payment', 'add_payment', 'edit_payment', 'delete_payment'
          ]::text[])
    ),
    'Admin and User receive Payment access only through explicit user_permission grants.'
);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_temp._s4_dba_02_results
        WHERE id IN (12, 13) AND NOT ok
    ) THEN
        RAISE EXCEPTION 'S4-DBA-02 Payment rights catalogue/defaults are missing.';
    END IF;
END
$$;

-- Sales writes and Payment access use explicit test-user grants, not Admin defaults.
INSERT INTO public.user_permission (user_id, right_id)
SELECT 'cccccccc-0000-4000-8000-000000000098'::uuid, rc.right_id
FROM public.rights_catalog AS rc
WHERE rc.right_code = ANY (ARRAY[
    'add_sale', 'delete_sale',
    'view_payment', 'add_payment', 'edit_payment', 'delete_payment'
]::text[])
ON CONFLICT (user_id, right_id) DO UPDATE
SET is_deleted = false,
    deleted_at = NULL;

SELECT pg_temp.check_balance(
    14,
    'Admin test user receives only its explicit Payment grants',
    app_private.has_right('view_payment')
    AND app_private.has_right('add_payment')
    AND app_private.has_right('edit_payment')
    AND app_private.has_right('delete_payment'),
    'The Admin fixture has the Payment rights through user_permission.'
);

INSERT INTO public.customer (custno, custname, address, payterm)
VALUES
    ('C9901', 'DB02 Customer A', 'Local test only', 'COD'),
    ('C9902', 'DB02 Customer B', 'Local test only', 'COD'),
    ('C9903', 'DB02 Customer C', 'Local test only', 'COD');

INSERT INTO public.product (prodcode, description, unit)
VALUES
    ('Z99001', 'DB02 priced fixture', 'ea'),
    ('Z99002', 'DB02 missing-price fixture', 'ea');

INSERT INTO public.pricehist (prodcode, effdate, unitprice)
VALUES ('Z99001', '2026-01-01', 10.00);

INSERT INTO public.sales (transno, salesdate, custno)
VALUES
    ('B0000001', '2026-03-15', 'C9901'),
    ('B0000002', '2026-03-15', 'C9901'),
    ('B0000003', '2026-03-15', 'C9901'),
    ('B0000004', '2026-03-15', 'C9902'),
    ('B0000005', '2026-03-15', 'C9902'),
    ('B0000006', '2026-03-15', 'C9901'),
    ('B0000007', '2026-03-15', 'C9901'),
    ('B0000008', '2026-03-15', 'C9902');

INSERT INTO public.salesdetail (transno, prodcode, quantity)
VALUES
    ('B0000001', 'Z99001', 2.00),
    ('B0000002', 'Z99001', 1.00),
    ('B0000003', 'Z99001', 1.00),
    ('B0000004', 'Z99002', 1.00),
    ('B0000005', 'Z99001', 1.00),
    ('B0000006', 'Z99001', 10.00),
    ('B0000008', 'Z99001', 1.00);

INSERT INTO public.payment (orno, paydate, amount, transno)
VALUES
    ('R0000001', '2026-03-16', 5.00, 'B0000001'),
    ('R0000002', '2026-03-17', 3.00, 'B0000001'),
    ('R0000003', '2026-03-18', 99.00, 'B0000001'),
    ('R0000004', '2026-03-18', 12.00, 'B0000003'),
    ('R0000005', '2026-03-18', NULL, 'B0000005'),
    ('R0000006', '2026-03-18', 99.00, 'B0000006'),
    ('R0000007', '2026-03-18', 5.00, 'B0000008');

UPDATE public.payment
SET is_deleted = true
WHERE orno = 'R0000003';

UPDATE public.salesdetail
SET is_deleted = true
WHERE transno = 'B0000006';

UPDATE public.payment
SET is_deleted = true
WHERE orno = 'R0000006';

UPDATE public.sales
SET is_deleted = true
WHERE transno = 'B0000006';

SELECT pg_temp.check_balance(
    1,
    'Sums every active receipt and excludes a deleted payment',
    (SELECT transaction_total = 20.00 AND payments_total = 8.00 AND balance = 12.00
     FROM public.sales_balance_active WHERE transno = 'B0000001'),
    'The $20.00 sale less active receipts $5.00 + $3.00 has a $12.00 balance.'
);

SELECT pg_temp.check_balance(
    2,
    'Treats no active receipts as zero paid',
    (SELECT transaction_total = 10.00 AND payments_total = 0.00 AND balance = 10.00
     FROM public.sales_balance_active WHERE transno = 'B0000002'),
    'A sale without payment rows retains its full amount as the balance.'
);

SELECT pg_temp.check_balance(
    3,
    'Returns zero for an empty active sale',
    (SELECT transaction_total = 0.00 AND payments_total = 0.00 AND balance = 0.00
     FROM public.sales_balance_active WHERE transno = 'B0000007'),
    'The approved empty-line total is 0.00 and no receipts leave a 0.00 balance.'
);

SELECT pg_temp.check_balance(
    4,
    'Excludes a deleted sale with deleted details and receipts',
    NOT EXISTS (SELECT 1 FROM public.sales_balance_active WHERE transno = 'B0000006'),
    'A soft-deleted sale is absent from the active balance view.'
);

SELECT pg_temp.check_balance(
    5,
    'Propagates an incomplete sale total to its balance',
    (SELECT transaction_total IS NULL AND payments_total = 0.00 AND balance IS NULL
     FROM public.sales_balance_active WHERE transno = 'B0000004'),
    'A missing effective price cannot become a complete or partial balance.'
);

SELECT pg_temp.check_balance(
    6,
    'Propagates NULL payment amount instead of ignoring it',
    (SELECT transaction_total = 10.00 AND payments_total IS NULL AND balance IS NULL
     FROM public.sales_balance_active WHERE transno = 'B0000005'),
    'An active receipt with NULL amount makes paid total and balance incomplete.'
);

SELECT pg_temp.check_balance(
    7,
    'Allows a negative balance for an overpaid sale',
    (SELECT transaction_total = 10.00 AND payments_total = 12.00 AND balance = -2.00
     FROM public.sales_balance_active WHERE transno = 'B0000003'),
    'Balance is transaction total minus receipts and is not clamped at zero.'
);

SELECT pg_temp.check_balance(
    8,
    'Aggregates active customer balances and ignores deleted sales',
    (SELECT customer_balance = 20.00
     FROM public.customer_balance_active WHERE custno = 'C9901')
    AND (SELECT customer_balance = 0.00
         FROM public.customer_balance_active WHERE custno = 'C9903'),
    'Customer A is 12 + 10 - 2 + 0; deleted sale B0000006 is excluded. Customer C has no sales.'
);

SELECT pg_temp.check_balance(
    9,
    'Does not expose a partial customer total when any sale is incomplete',
    (SELECT customer_balance IS NULL
     FROM public.customer_balance_active WHERE custno = 'C9902'),
    'A valid 5.00 balance cannot hide an incomplete sale or NULL payment amount.'
);

SELECT pg_temp.check_balance(
    10,
    'Marks both balance views security invoker',
    (SELECT reloptions @> ARRAY['security_invoker=true']
     FROM pg_catalog.pg_class WHERE oid = 'public.sales_balance_active'::regclass)
    AND (SELECT reloptions @> ARRAY['security_invoker=true']
         FROM pg_catalog.pg_class WHERE oid = 'public.customer_balance_active'::regclass),
    'The views must use caller privileges and preserve underlying security boundaries.'
);

SELECT pg_temp.check_balance(
    11,
    'Does not grant balance views to PUBLIC or API roles before authorization',
    NOT has_table_privilege('anon', 'public.sales_balance_active', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.sales_balance_active', 'SELECT')
    AND NOT has_table_privilege('service_role', 'public.sales_balance_active', 'SELECT')
    AND NOT has_table_privilege('anon', 'public.customer_balance_active', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.customer_balance_active', 'SELECT')
    AND NOT has_table_privilege('service_role', 'public.customer_balance_active', 'SELECT'),
    'No Data API or service role receives access while issue #64 authorization is unresolved.'
);

SELECT id, test_name, ok, detail
FROM pg_temp._s4_dba_02_results
ORDER BY id;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_temp._s4_dba_02_results WHERE NOT ok) THEN
        RAISE EXCEPTION 'S4-DBA-02 payment balance tests failed.';
    END IF;
END
$$;

ROLLBACK;
