-- TST-02 payment/balance integration checks.
-- DISPOSABLE-ONLY: use PostgreSQL 17.11 on a Unix socket with TCP disabled.
-- Requires main + seed, HR/DB06, S4-DBA-01 (#45), and S4-DBA-02 (#49).
-- The fixture transaction rolls back; never run on a hosted project.

DO $$
BEGIN
    IF pg_catalog.current_database() <> 's4_tst02_disposable'
       OR pg_catalog.inet_server_addr() IS NOT NULL
       OR pg_catalog.current_setting('server_version') <> '17.11' THEN
        RAISE EXCEPTION 'TST-02 requires the dedicated local PostgreSQL 17.11 Unix-socket database.';
    END IF;
END
$$;

BEGIN;

CREATE TEMP TABLE pg_temp._s4_tst02_results (
    id integer PRIMARY KEY,
    name text NOT NULL,
    ok boolean NOT NULL,
    detail text NOT NULL
);

CREATE OR REPLACE FUNCTION pg_temp.check_payment(
    p_id integer,
    p_name text,
    p_ok boolean,
    p_detail text
)
RETURNS void
LANGUAGE sql
AS $$
    INSERT INTO pg_temp._s4_tst02_results (id, name, ok, detail)
    VALUES (p_id, p_name, p_ok, p_detail)
    ON CONFLICT (id) DO UPDATE
    SET name = EXCLUDED.name,
        ok = EXCLUDED.ok,
        detail = EXCLUDED.detail;
$$;

CREATE OR REPLACE FUNCTION pg_temp.statement_sqlstate(p_statement text)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
    v_sqlstate text;
BEGIN
    BEGIN
        EXECUTE p_statement;
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
        RETURN v_sqlstate;
    END;
    RETURN NULL;
END
$$;

INSERT INTO auth.users (id, email)
VALUES ('eeeeeeee-0000-4000-8000-000000000621', 's4-tst02-payments@hope.example')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status, is_blocked)
SELECT 'eeeeeeee-0000-4000-8000-000000000621', 's4-tst02-payments@hope.example',
       'TST', 'Payment', r.role_id, 'active', false
FROM public.app_role AS r
WHERE r.role_code = 'superadmin'
ON CONFLICT (id) DO UPDATE
SET role_id = EXCLUDED.role_id,
    account_status = 'active',
    is_blocked = false;

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000621","email":"s4-tst02-payments@hope.example","role":"authenticated"}';

INSERT INTO public.customer (custno, custname, address, payterm)
VALUES
    ('C6201', 'TST Buyer A', 'Disposable', 'COD'),
    ('C6202', 'TST Buyer B', 'Disposable', 'COD'),
    ('C6203', 'TST Buyer C', 'Disposable', 'COD');

INSERT INTO public.employee (empno, lastname, firstname, gender, birthdate, hiredate)
VALUES ('E6201', 'Tester', 'Sales', 'F', DATE '1990-01-01', DATE '2000-01-01');

INSERT INTO public.product (prodcode, description, unit)
VALUES
    ('P62001', 'TST priced item', 'ea'),
    ('P62002', 'TST no-price item', 'ea');

INSERT INTO public.pricehist (prodcode, effdate, unitprice)
VALUES
    ('P62001', DATE '2026-03-01', 10.00),
    ('P62001', DATE '2026-03-20', 25.00);

INSERT INTO public.sales (transno, salesdate, custno, empno)
VALUES
    ('TST62001', DATE '2026-03-15', 'C6201', 'E6201'),
    ('TST62002', DATE '2026-03-15', 'C6201', 'E6201'),
    ('TST62003', DATE '2026-03-15', 'C6202', 'E6201'),
    ('TST62004', DATE '2026-03-15', 'C6202', 'E6201'),
    ('TST62005', DATE '2026-03-15', 'C6202', 'E6201');

INSERT INTO public.salesdetail (transno, prodcode, quantity)
VALUES
    ('TST62001', 'P62001', 2.00),
    ('TST62002', 'P62001', 1.00),
    ('TST62003', 'P62002', 1.00),
    ('TST62004', 'P62001', 1.00);

INSERT INTO public.payment (orno, paydate, amount, transno)
VALUES
    ('RCP62001', DATE '2026-03-16', 5.00, 'TST62001'),
    ('RCP62002', DATE '2026-03-17', 3.00, 'TST62001'),
    ('RCP62003', DATE '2026-03-18', 99.00, 'TST62001'),
    ('RCP62004', DATE '2026-03-16', 12.00, 'TST62002'),
    ('RCP62005', DATE '2026-03-16', NULL, 'TST62004');

UPDATE public.payment
SET is_deleted = true
WHERE orno = 'RCP62003';

SELECT pg_temp.check_payment(
    1,
    'Multiple partial receipts reconcile to the active balance',
    (SELECT transaction_total = 20.00 AND payments_total = 8.00 AND balance = 12.00
     FROM public.sales_balance_active WHERE transno = 'TST62001'),
    'The 20.00 sale less active receipts 5.00 + 3.00 leaves 12.00; the 99.00 deleted receipt is excluded.'
);

UPDATE public.payment
SET is_deleted = true
WHERE orno = 'RCP62002';

SELECT pg_temp.check_payment(
    2,
    'Deleting a receipt increases the outstanding balance',
    (SELECT payments_total = 5.00 AND balance = 15.00
     FROM public.sales_balance_active WHERE transno = 'TST62001'),
    'Only active receipts contribute to the paid total.'
);

SELECT pg_temp.check_payment(
    3,
    'An overpaid transaction has a negative derived balance',
    (SELECT transaction_total = 10.00 AND payments_total = 12.00 AND balance = -2.00
     FROM public.sales_balance_active WHERE transno = 'TST62002'),
    'The view calculates total minus active receipts; this does not specify the Payment API posting limit.'
);

SELECT pg_temp.check_payment(
    4,
    'A sale with no eligible price keeps an incomplete NULL balance',
    (SELECT transaction_total IS NULL AND payments_total = 0.00 AND balance IS NULL
     FROM public.sales_balance_active WHERE transno = 'TST62003'),
    'Missing price is incomplete, not a rejected or zero-valued transaction.'
);

SELECT pg_temp.check_payment(
    5,
    'An active NULL receipt amount propagates to the sale balance',
    (SELECT transaction_total = 10.00 AND payments_total IS NULL AND balance IS NULL
     FROM public.sales_balance_active WHERE transno = 'TST62004'),
    'The view does not hide an active receipt with unknown amount.'
);

SELECT pg_temp.check_payment(
    6,
    'An empty active sale has a zero balance',
    (SELECT transaction_total = 0.00 AND payments_total = 0.00 AND balance = 0.00
     FROM public.sales_balance_active WHERE transno = 'TST62005'),
    'An empty active sale totals 0.00 under the documented inference.'
);

SELECT pg_temp.check_payment(
    7,
    'Customer balance sums multiple active transaction balances',
    (SELECT customer_balance = 13.00
     FROM public.customer_balance_active WHERE custno = 'C6201'),
    'Buyer A has a 15.00 partial-payment balance and a -2.00 overpaid transaction balance.'
);

SELECT pg_temp.check_payment(
    8,
    'A customer balance becomes NULL when any active sale balance is incomplete',
    (SELECT customer_balance IS NULL
     FROM public.customer_balance_active WHERE custno = 'C6202'),
    'Incomplete price and payment rows do not become partial or zero customer balances.'
);

SELECT pg_temp.check_payment(
    9,
    'A customer without active sales has a zero balance',
    (SELECT customer_balance = 0.00
     FROM public.customer_balance_active WHERE custno = 'C6203'),
    'No active sale rows yield 0.00.'
);

SELECT pg_temp.check_payment(
    10,
    'An unknown transaction reference is rejected by the foreign key',
    pg_temp.statement_sqlstate(
        $sql$INSERT INTO public.payment (orno, paydate, amount, transno)
             VALUES ('RCP62006', DATE '2026-03-16', 1.00, 'MISSING')$sql$
    ) = '23503',
    'Payment cannot reference a missing Sale.'
);

SELECT pg_temp.check_payment(
    11,
    'Official receipt identity is unique',
    pg_temp.statement_sqlstate(
        $sql$INSERT INTO public.payment (orno, paydate, amount, transno)
             VALUES ('RCP62001', DATE '2026-03-17', 1.00, 'TST62002')$sql$
    ) = '23505',
    'Duplicate ORNo is rejected by the primary key.'
);

SELECT pg_temp.check_payment(
    12,
    'Balance views remain ungranted to API roles pending issue #57 authorization',
    NOT pg_catalog.has_table_privilege('anon', 'public.sales_balance_active', 'SELECT')
    AND NOT pg_catalog.has_table_privilege('authenticated', 'public.sales_balance_active', 'SELECT')
    AND NOT pg_catalog.has_table_privilege('service_role', 'public.sales_balance_active', 'SELECT')
    AND NOT pg_catalog.has_table_privilege('anon', 'public.customer_balance_active', 'SELECT')
    AND NOT pg_catalog.has_table_privilege('authenticated', 'public.customer_balance_active', 'SELECT')
    AND NOT pg_catalog.has_table_privilege('service_role', 'public.customer_balance_active', 'SELECT'),
    'The DB view contract is not an API authorization boundary.'
);

SELECT id, name, ok, detail
FROM pg_temp._s4_tst02_results
ORDER BY id;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_temp._s4_tst02_results WHERE NOT ok) THEN
        RAISE EXCEPTION 'TST-02 payment/balance integration checks failed.';
    END IF;
END
$$;

ROLLBACK;
