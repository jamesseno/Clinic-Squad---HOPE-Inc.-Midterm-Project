-- S4-DEV-03 issue #57 payment writes.
-- Run after all migrations and seed.sql in a disposable database. Rolls back.

BEGIN;

CREATE TEMP TABLE pg_temp._s4_dev_03_results (
    id integer PRIMARY KEY,
    test_name text NOT NULL,
    ok boolean NOT NULL,
    detail text NOT NULL
);

CREATE TEMP TABLE pg_temp._s4_dev_03_receipts (
    label text PRIMARY KEY,
    orno varchar,
    paydate date,
    amount numeric,
    transno varchar,
    payments_total numeric,
    balance numeric
);

CREATE OR REPLACE FUNCTION pg_temp.check_payment(
    p_id integer,
    p_name text,
    p_ok boolean,
    p_detail text
)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO pg_temp._s4_dev_03_results (id, test_name, ok, detail)
    VALUES (p_id, p_name, COALESCE(p_ok, false), p_detail);
END
$$;

CREATE OR REPLACE FUNCTION pg_temp.payment_error(
    p_orno varchar,
    p_paydate date,
    p_amount numeric,
    p_transno varchar
)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
    v_sqlstate text;
BEGIN
    PERFORM 1
    FROM public.create_payment(p_orno, p_paydate, p_amount, p_transno);
    RETURN '00000';
EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    RETURN v_sqlstate;
END
$$;

INSERT INTO auth.users (id, email)
VALUES
    ('dddddddd-0000-4000-8000-000000000097', 's4-dev-03@hope.example'),
    ('dddddddd-0000-4000-8000-000000000096', 's4-dev-03-denied@hope.example')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status, is_blocked)
SELECT u.id, u.email, 'Sprint', 'Payment', r.role_id, 'active', false
FROM auth.users AS u
CROSS JOIN public.app_role AS r
WHERE u.id IN (
    'dddddddd-0000-4000-8000-000000000097',
    'dddddddd-0000-4000-8000-000000000096'
)
  AND r.role_code = 'admin'
ON CONFLICT (id) DO UPDATE
SET role_id = EXCLUDED.role_id,
    account_status = EXCLUDED.account_status,
    is_blocked = EXCLUDED.is_blocked;

INSERT INTO public.user_permission (user_id, right_id)
SELECT 'dddddddd-0000-4000-8000-000000000097'::uuid, rc.right_id
FROM public.rights_catalog AS rc
WHERE rc.right_code = ANY (ARRAY[
    'add_customer', 'add_product', 'add_price', 'add_sale',
    'add_sale_detail', 'delete_sale', 'delete_sale_detail', 'add_payment'
]::text[])
ON CONFLICT (user_id, right_id) DO UPDATE
SET is_deleted = false,
    deleted_at = NULL;

SET LOCAL request.jwt.claims =
    '{"sub":"dddddddd-0000-4000-8000-000000000097","email":"s4-dev-03@hope.example","role":"authenticated"}';

INSERT INTO public.customer (custno, custname, address, payterm)
VALUES ('C9801', 'S4 DEV03 fixture', 'Local test only', 'COD');

INSERT INTO public.product (prodcode, description, unit)
VALUES
    ('Z98001', 'S4 DEV03 priced', 'ea'),
    ('Z98002', 'S4 DEV03 missing price', 'ea');

INSERT INTO public.pricehist (prodcode, effdate, unitprice)
VALUES ('Z98001', '2026-01-01', 10.00);

INSERT INTO public.sales (transno, salesdate, custno)
VALUES
    ('TR990001', '2026-05-01', 'C9801'),
    ('TR990002', '2026-05-01', 'C9801'),
    ('TR990003', '2026-05-01', 'C9801'),
    ('TR990005', '2026-05-01', 'C9801');

INSERT INTO public.sales (transno, salesdate, custno, is_deleted)
VALUES ('TR990004', '2026-05-01', 'C9801', true);

INSERT INTO public.salesdetail (transno, prodcode, quantity)
VALUES
    ('TR990001', 'Z98001', 10.00),
    ('TR990002', 'Z98001', 1.00),
    ('TR990003', 'Z98002', 1.00),
    ('TR990005', 'Z98001', 1.00);

-- Imported historical overpayment remains visible and is not altered by the write guard.
INSERT INTO public.payment (orno, paydate, amount, transno)
VALUES ('OR990004', '2026-05-01', 12.00, 'TR990002');

SELECT pg_temp.check_payment(
    1,
    'Authenticated users cannot read or mutate the Payment table directly',
    NOT has_table_privilege('authenticated', 'public.payment', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.payment', 'INSERT')
    AND NOT has_table_privilege('authenticated', 'public.payment', 'UPDATE')
    AND NOT has_table_privilege('authenticated', 'public.payment', 'DELETE')
    AND has_function_privilege(
        'authenticated',
        'public.create_payment(character varying,date,numeric,character varying)',
        'EXECUTE'
    ),
    'Payment access is through the checked RPC, not direct table privileges.'
);

INSERT INTO pg_temp._s4_dev_03_receipts
SELECT 'partial', p.orno, p.paydate, p.amount, p.transno, p.payments_total, p.balance
FROM public.create_payment('OR990001', '2026-05-02', 40.00, 'TR990001') AS p;

SELECT pg_temp.check_payment(
    2,
    'Creates the receipt but hides receipt and balance fields without view_payment',
    (SELECT orno IS NULL AND paydate IS NULL AND amount IS NULL AND transno IS NULL
            AND payments_total IS NULL AND balance IS NULL
         FROM pg_temp._s4_dev_03_receipts WHERE label = 'partial')
    AND (SELECT stamp LIKE 'ADD %'
         FROM public.payment WHERE orno = 'OR990001')
    AND (SELECT balance = 60.00
         FROM public.sales_balance_active WHERE transno = 'TR990001')
    AND EXISTS (
        SELECT 1 FROM public.audit_log
        WHERE table_name = 'payment'
          AND action = 'ADD'
          AND record_key = 'OR990001'
          AND action_by = 's4-dev-03@hope.example'
    ),
    'The receipt is persisted and audited, but its fields and balance are not returned.'
);

INSERT INTO public.user_permission (user_id, right_id)
SELECT 'dddddddd-0000-4000-8000-000000000097'::uuid, rc.right_id
FROM public.rights_catalog AS rc
WHERE rc.right_code = 'view_payment'
ON CONFLICT (user_id, right_id) DO UPDATE
SET is_deleted = false,
    deleted_at = NULL;

INSERT INTO pg_temp._s4_dev_03_receipts
SELECT 'final', p.orno, p.paydate, p.amount, p.transno, p.payments_total, p.balance
FROM public.create_payment('OR990002', '2026-05-03', 60.00, 'TR990001') AS p;

SELECT pg_temp.check_payment(
    3,
    'Accepts a second valid receipt up to the exact remaining balance',
    (SELECT orno = 'OR990002' AND paydate = '2026-05-03'
            AND amount = 60.00 AND transno = 'TR990001'
            AND payments_total = 100.00 AND balance = 0.00
         FROM pg_temp._s4_dev_03_receipts WHERE label = 'final')
    AND (SELECT balance = 0.00
         FROM public.sales_balance_active WHERE transno = 'TR990001'),
    'Multiple receipts sum to the $100.00 transaction total.'
);

SELECT pg_temp.check_payment(
    4,
    'Rejects a new receipt above the current balance',
    pg_temp.payment_error('OR990003', '2026-05-04', 0.01, 'TR990001') = '23514'
    AND NOT EXISTS (SELECT 1 FROM public.payment WHERE orno = 'OR990003'),
    'A fully paid sale cannot accept another positive receipt.'
);

SELECT pg_temp.check_payment(
    5,
    'Preserves an existing negative balance and rejects another payment',
    (SELECT balance = -2.00
     FROM public.sales_balance_active WHERE transno = 'TR990002')
    AND pg_temp.payment_error('OR990005', '2026-05-04', 0.01, 'TR990002') = '23514'
    AND (SELECT balance = -2.00
         FROM public.sales_balance_active WHERE transno = 'TR990002'),
    'The write rule does not clamp or rewrite a historical overpayment.'
);

SELECT pg_temp.check_payment(
    6,
    'Rejects duplicate receipt numbers',
    pg_temp.payment_error('OR990001', '2026-05-04', 1.00, 'TR990005') = '23505',
    'Receipt identity remains unique across all sales.'
);

SELECT pg_temp.check_payment(
    7,
    'Rejects incomplete sale totals',
    pg_temp.payment_error('OR990006', '2026-05-04', 1.00, 'TR990003') = '22023',
    'A missing sale-date price cannot authorize a receipt.'
);

SELECT pg_temp.check_payment(
    8,
    'Rejects deleted or unknown sales',
    pg_temp.payment_error('OR990007', '2026-05-04', 1.00, 'TR990004') = '23503',
    'Deleted sales cannot receive a new receipt.'
);

SELECT pg_temp.check_payment(
    9,
    'Rejects amounts with sub-cent precision',
    pg_temp.payment_error('OR990008', '2026-05-04', 1.001, 'TR990005') = '22023',
    'The decimal amount is not silently rounded to the database scale.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"dddddddd-0000-4000-8000-000000000096","email":"s4-dev-03-denied@hope.example","role":"authenticated"}';

SELECT pg_temp.check_payment(
    10,
    'Rejects an authenticated user without add_payment',
    pg_temp.payment_error('OR990009', '2026-05-04', 1.00, 'TR990005') = '42501',
    'The RPC checks the effective right independently of the API route.'
);

SELECT id, test_name, ok, detail
FROM pg_temp._s4_dev_03_results
ORDER BY id;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_temp._s4_dev_03_results WHERE NOT ok)
       OR (SELECT count(*) FROM pg_temp._s4_dev_03_results) <> 10 THEN
        RAISE EXCEPTION 'S4-DEV-03 payment write checks failed.';
    END IF;
END
$$;

ROLLBACK;
