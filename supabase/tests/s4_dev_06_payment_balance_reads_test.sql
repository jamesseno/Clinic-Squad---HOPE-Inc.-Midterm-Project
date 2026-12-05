-- S4-DEV-06 issue #61 payment balance reads.
-- Run after all migrations and seed.sql in a disposable database. Rolls back.

BEGIN;

CREATE TEMP TABLE pg_temp._s4_dev_06_results (
    id integer PRIMARY KEY,
    test_name text NOT NULL,
    ok boolean NOT NULL,
    detail text NOT NULL
);

CREATE OR REPLACE FUNCTION pg_temp.check_payment_balance(
    p_id integer,
    p_name text,
    p_ok boolean,
    p_detail text
)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO pg_temp._s4_dev_06_results (id, test_name, ok, detail)
    VALUES (p_id, p_name, COALESCE(p_ok, false), p_detail);
END
$$;

CREATE OR REPLACE FUNCTION pg_temp.balance_error(p_kind text, p_key text)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
    v_sqlstate text;
BEGIN
    IF p_kind = 'sale' THEN
        PERFORM 1 FROM public.payment_balance_for_sale(p_key);
    ELSE
        PERFORM 1 FROM public.payment_balance_for_customer(p_key);
    END IF;
    RETURN '00000';
EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    RETURN v_sqlstate;
END
$$;

INSERT INTO auth.users (id, email)
VALUES
    ('ffffffff-0000-4000-8000-000000000061', 's4-dev-06@hope.example'),
    ('ffffffff-0000-4000-8000-000000000062', 's4-dev-06-denied@hope.example')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status, is_blocked)
SELECT u.id, u.email, 'Sprint', 'Balance Read', r.role_id, 'active', false
FROM auth.users AS u
CROSS JOIN public.app_role AS r
WHERE u.id IN (
    'ffffffff-0000-4000-8000-000000000061',
    'ffffffff-0000-4000-8000-000000000062'
)
  AND r.role_code = 'admin'
ON CONFLICT (id) DO UPDATE
SET role_id = EXCLUDED.role_id,
    account_status = EXCLUDED.account_status,
    is_blocked = EXCLUDED.is_blocked;

INSERT INTO public.user_permission (user_id, right_id)
SELECT 'ffffffff-0000-4000-8000-000000000061'::uuid, rc.right_id
FROM public.rights_catalog AS rc
WHERE rc.right_code = ANY (ARRAY[
    'add_customer', 'delete_customer', 'add_product', 'add_price', 'add_sale',
    'add_sale_detail', 'add_payment', 'view_payment'
]::text[])
ON CONFLICT (user_id, right_id) DO UPDATE
SET is_deleted = false,
    deleted_at = NULL;

SET LOCAL request.jwt.claims =
    '{"sub":"ffffffff-0000-4000-8000-000000000061","email":"s4-dev-06@hope.example","role":"authenticated"}';

INSERT INTO public.customer (custno, custname, address, payterm)
VALUES
    ('C9601', 'S4 DEV06 C9601', 'Local test only', 'COD'),
    ('C9602', 'S4 DEV06 C9602', 'Local test only', 'COD'),
    ('C9603', 'S4 DEV06 C9603', 'Local test only', 'COD'),
    ('C9604', 'S4 DEV06 C9604', 'Local test only', 'COD');

UPDATE public.customer SET is_deleted = true WHERE custno = 'C9604';

INSERT INTO public.product (prodcode, description, unit)
VALUES
    ('Z96001', 'S4 DEV06 priced', 'ea'),
    ('Z96002', 'S4 DEV06 missing price', 'ea');

INSERT INTO public.pricehist (prodcode, effdate, unitprice)
VALUES ('Z96001', '2026-01-01', 10.00);

INSERT INTO public.sales (transno, salesdate, custno)
VALUES
    ('TR960001', '2026-05-01', 'C9601'),
    ('TR960002', '2026-05-01', 'C9601'),
    ('TR960003', '2026-05-01', 'C9602');

INSERT INTO public.sales (transno, salesdate, custno, is_deleted)
VALUES ('TR960004', '2026-05-01', 'C9604', true);

INSERT INTO public.salesdetail (transno, prodcode, quantity)
VALUES
    ('TR960001', 'Z96001', 2.00),
    ('TR960002', 'Z96002', 1.00),
    ('TR960003', 'Z96001', 1.00);

INSERT INTO public.payment (orno, paydate, amount, transno)
VALUES
    ('OR960001', '2026-05-02', 5.00, 'TR960001'),
    ('OR960002', '2026-05-02', 2.00, 'TR960002'),
    ('OR960003', '2026-05-02', 12.00, 'TR960003');

INSERT INTO public.payment (orno, paydate, amount, transno, is_deleted)
VALUES ('OR960005', '2026-05-04', 50.00, 'TR960001', true);

SELECT * FROM public.create_payment('OR960004', '2026-05-03', 3.00, 'TR960001');

SELECT pg_temp.check_payment_balance(
    1,
    'Payment views are not directly readable, while authorized RPCs are executable',
    NOT has_table_privilege('authenticated', 'public.sales_balance_active', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.customer_balance_active', 'SELECT')
    AND has_function_privilege(
        'authenticated',
        'public.payment_balance_for_sale(character varying)',
        'EXECUTE'
    )
    AND has_function_privilege(
        'authenticated',
        'public.payment_balance_for_customer(character varying)',
        'EXECUTE'
    ),
    'Balances are read through rights-checked RPCs, not direct view privileges.'
);

SELECT pg_temp.check_payment_balance(
    2,
    'Shows the refreshed balance and active payment history after a payment',
    (SELECT transno = 'TR960001' AND payments_total = 8.00 AND balance = 12.00
            AND pg_catalog.jsonb_array_length(payments) = 2
            AND payments @> '[{"orno":"OR960001"}]'::jsonb
            AND payments @> '[{"orno":"OR960004"}]'::jsonb
            AND NOT payments @> '[{"orno":"OR960005"}]'::jsonb
     FROM public.payment_balance_for_sale('TR960001'))
    AND position(
        'transaction_total' IN pg_catalog.pg_get_function_result(
            'public.payment_balance_for_sale(character varying)'::regprocedure
        )
    ) = 0,
    'Only active receipts are returned with the updated paid/balance values; sale totals remain under view_sale_detail.'
);

SELECT pg_temp.check_payment_balance(
    3,
    'Does not return partial paid totals for an incomplete sale',
    (SELECT payments_total IS NULL AND balance IS NULL
     FROM public.payment_balance_for_sale('TR960002')),
    'Missing sale-date price prevents a partial payment or balance from being shown.'
);

SELECT pg_temp.check_payment_balance(
    4,
    'Preserves a historical negative sale balance',
    (SELECT payments_total = 12.00 AND balance = -2.00
     FROM public.payment_balance_for_sale('TR960003')),
    'Read balances are not clamped at zero.'
);

SELECT pg_temp.check_payment_balance(
    5,
    'Propagates an incomplete sale into the customer aggregate',
    (SELECT customer_balance IS NULL
     FROM public.payment_balance_for_customer('C9601')),
    'A customer balance stays NULL when any active sale balance is incomplete.'
);

SELECT pg_temp.check_payment_balance(
    6,
    'Aggregates negative balances for a customer',
    (SELECT customer_balance = -2.00
     FROM public.payment_balance_for_customer('C9602')),
    'Customer total matches the negative balance of its overpaid sale.'
);

SELECT pg_temp.check_payment_balance(
    7,
    'Returns zero for an active customer with no sales',
    (SELECT customer_balance = 0.00
     FROM public.payment_balance_for_customer('C9603')),
    'No active sales produce a zero customer balance.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"ffffffff-0000-4000-8000-000000000062","email":"s4-dev-06-denied@hope.example","role":"authenticated"}';

SELECT pg_temp.check_payment_balance(
    8,
    'Rejects reads for users without view_payment',
    pg_temp.balance_error('sale', 'TR960001') = '42501',
    'The database checks the view right independently of the API route.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"ffffffff-0000-4000-8000-000000000061","email":"s4-dev-06@hope.example","role":"authenticated"}';

SELECT pg_temp.check_payment_balance(
    9,
    'Rejects missing or inactive records',
    pg_temp.balance_error('sale', 'TR960004') = '23503'
    AND pg_temp.balance_error('customer', 'C9604') = '23503',
    'Inactive rows do not appear in the active balance views.'
);

SELECT id, test_name, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS result, detail
FROM pg_temp._s4_dev_06_results
ORDER BY id;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_temp._s4_dev_06_results WHERE NOT ok)
       OR (SELECT count(*) FROM pg_temp._s4_dev_06_results) <> 9 THEN
        RAISE EXCEPTION 'S4-DEV-06 payment balance read checks failed.';
    END IF;
END
$$;

ROLLBACK;
