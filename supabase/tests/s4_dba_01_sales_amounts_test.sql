-- Sprint 4 DB Admin 01: sale-date pricing, active-line totals, and privileges.
-- Run after migrations and seed in a disposable database. The transaction rolls back.

BEGIN;

CREATE TEMP TABLE _s4_dba_01_results (
    id integer PRIMARY KEY,
    name text NOT NULL,
    ok boolean NOT NULL,
    detail text
);

CREATE OR REPLACE FUNCTION pg_temp.check(
    p_id integer,
    p_name text,
    p_ok boolean,
    p_detail text
)
RETURNS void
LANGUAGE sql
AS $$
    INSERT INTO pg_temp._s4_dba_01_results (id, name, ok, detail)
    VALUES (p_id, p_name, p_ok, p_detail)
    ON CONFLICT (id) DO UPDATE
       SET name = EXCLUDED.name, ok = EXCLUDED.ok, detail = EXCLUDED.detail;
$$;

INSERT INTO auth.users (id, email)
VALUES ('dddddddd-0000-4000-8000-000000000099', 's4-dba-01@hope.example')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status, is_blocked)
SELECT 'dddddddd-0000-4000-8000-000000000099'::uuid,
       's4-dba-01@hope.example', 'Sprint', 'Tester', role_id, 'active', false
FROM public.app_role
WHERE role_code = 'admin'
ON CONFLICT (id) DO UPDATE
SET role_id = EXCLUDED.role_id,
    account_status = EXCLUDED.account_status,
    is_blocked = EXCLUDED.is_blocked;

-- Grant only the Sales actions needed to create and tombstone the fixtures.
INSERT INTO public.user_permission (user_id, right_id)
SELECT 'dddddddd-0000-4000-8000-000000000099', right_id
FROM public.rights_catalog
WHERE right_code IN ('add_sale', 'delete_sale')
ON CONFLICT DO NOTHING;

-- The disposable owner creates fixtures while the JWT claim lets existing
-- Customer/Product/Price guards evaluate the seeded Admin rights.
SET LOCAL request.jwt.claims =
    '{"sub":"dddddddd-0000-4000-8000-000000000099","email":"s4-dba-01@hope.example","role":"authenticated"}';

INSERT INTO public.product (prodcode, description, unit) VALUES
    ('P00001', 'S4 test before-date price', 'ea'),
    ('P00002', 'S4 test same-date price', 'ea'),
    ('P00003', 'S4 test future-only price', 'ea'),
    ('P00004', 'S4 test latest eligible price', 'ea'),
    ('P00005', 'S4 test deleted newer price', 'ea'),
    ('P00006', 'S4 test deleted product', 'ea'),
    ('P00007', 'S4 test null sale date', 'ea'),
    ('P00008', 'S4 test no price history', 'ea'),
    ('P00009', 'S4 test null quantity', 'ea'),
    ('P00010', 'S4 test zero quantity', 'ea'),
    ('P00011', 'S4 test exact decimal line', 'ea'),
    ('P00012', 'S4 test multiple line A', 'ea'),
    ('P00013', 'S4 test multiple line B', 'ea'),
    ('P00014', 'S4 test active remaining line', 'ea'),
    ('P00015', 'S4 test deleted line', 'ea'),
    ('P00016', 'S4 test incomplete valid line', 'ea'),
    ('P00017', 'S4 test missing-price line', 'ea'),
    ('P00018', 'S4 test null-quantity line', 'ea');

INSERT INTO public.pricehist (prodcode, effdate, unitprice) VALUES
    ('P00001', '2026-03-01', 10.10),
    ('P00002', '2026-03-15', 12.34),
    ('P00003', '2026-03-16', 9.99),
    ('P00004', '2026-02-01', 1.00),
    ('P00004', '2026-03-10', 2.00),
    ('P00004', '2026-03-20', 99.00),
    ('P00005', '2026-02-01', 2.00),
    ('P00005', '2026-03-10', 9.00),
    ('P00006', '2026-03-01', 3.00),
    ('P00007', '2026-03-01', 4.00),
    ('P00009', '2026-03-01', 5.50),
    ('P00010', '2026-03-01', 6.25),
    ('P00011', '2026-03-01', 12.34),
    ('P00012', '2026-03-01', 12.34),
    ('P00013', '2026-03-01', 2.50),
    ('P00014', '2026-03-01', 1.25),
    ('P00015', '2026-03-01', 99.00),
    ('P00016', '2026-03-01', 10.00),
    ('P00018', '2026-03-01', 8.00);

UPDATE public.pricehist
SET is_deleted = true
WHERE prodcode IN ('P00005', 'P00006')
  AND (prodcode = 'P00006' OR effdate = '2026-03-10');

INSERT INTO public.sales (transno, salesdate) VALUES
    ('T0000001', '2026-03-15'),
    ('T0000002', '2026-03-15'),
    ('T0000003', '2026-03-15'),
    ('T0000004', '2026-03-15'),
    ('T0000005', '2026-03-15'),
    ('T0000006', '2026-03-15'),
    ('T0000007', NULL),
    ('T0000008', '2026-03-15'),
    ('T0000009', '2026-03-15'),
    ('T0000010', '2026-03-15'),
    ('T0000011', '2026-03-15'),
    ('T0000012', '2026-03-15'),
    ('T0000013', '2026-03-15'),
    ('T0000014', '2026-03-15'),
    ('T0000015', '2026-03-15'),
    ('T0000016', '2026-03-15'),
    ('T0000017', '2026-03-15');

INSERT INTO public.salesdetail (transno, prodcode, quantity) VALUES
    ('T0000001', 'P00001', 2.00),
    ('T0000002', 'P00002', 1.00),
    ('T0000003', 'P00003', 1.00),
    ('T0000004', 'P00004', 1.00),
    ('T0000005', 'P00005', 1.00),
    ('T0000006', 'P00006', 1.00),
    ('T0000007', 'P00007', 1.00),
    ('T0000008', 'P00008', 1.00),
    ('T0000009', 'P00009', NULL),
    ('T0000010', 'P00010', 0.00),
    ('T0000011', 'P00011', 3.00),
    ('T0000012', 'P00012', 3.00),
    ('T0000012', 'P00013', 4.00),
    ('T0000013', 'P00014', 2.00),
    ('T0000013', 'P00015', 1.00),
    ('T0000014', 'P00014', 1.00),
    ('T0000016', 'P00016', 1.00),
    ('T0000016', 'P00017', 1.00),
    ('T0000016', 'P00018', NULL),
    ('T0000017', 'P00003', 1.00),
    ('T0000017', 'P00008', 1.00);

UPDATE public.salesdetail
SET is_deleted = true
WHERE transno = 'T0000006'
   OR (transno = 'T0000013' AND prodcode = 'P00015')
   OR transno = 'T0000014';
UPDATE public.sales SET is_deleted = true WHERE transno = 'T0000014';
-- DB06 refuses to delete a Product while it has an active Sale Detail.
UPDATE public.product SET is_deleted = true WHERE prodcode = 'P00006';

SELECT pg_temp.check(1, 'uses an eligible price effective before the sale date',
    (SELECT unit_price = 10.10 AND line_amount = 20.20
     FROM public.sales_line_amounts_active
     WHERE transno = 'T0000001' AND prodcode = 'P00001'),
    'Expected 2.00 × 10.10 = 20.20.');

SELECT pg_temp.check(2, 'includes a price effective on the sale date',
    (SELECT unit_price = 12.34 AND line_amount = 12.34
     FROM public.sales_line_amounts_active
     WHERE transno = 'T0000002' AND prodcode = 'P00002'),
    'The effective-date boundary is inclusive.');

SELECT pg_temp.check(3, 'chooses the latest eligible historical price',
    (SELECT unit_price = 2.00
     FROM public.sales_line_amounts_active
     WHERE transno = 'T0000004' AND prodcode = 'P00004'),
    'The later future price must not replace the latest eligible price.');

SELECT pg_temp.check(4, 'excludes a future-only price',
    (SELECT unit_price IS NULL AND line_amount IS NULL
     FROM public.sales_line_amounts_active
     WHERE transno = 'T0000003' AND prodcode = 'P00003'),
    'No price effective by the sale date means no amount.');

SELECT pg_temp.check(5, 'returns NULL when there is no eligible historical price',
    (SELECT unit_price IS NULL AND line_amount IS NULL
     FROM public.sales_line_amounts_active
     WHERE transno = 'T0000008' AND prodcode = 'P00008')
    AND (SELECT unit_price IS NULL AND line_amount IS NULL
         FROM public.sales_line_amounts_active
         WHERE transno = 'T0000007' AND prodcode = 'P00007'),
    'No history and a NULL sale date have no eligible price.');

SELECT pg_temp.check(6, 'ignores a deleted price and uses the prior active price',
    (SELECT unit_price = 2.00
     FROM public.sales_line_amounts_active
     WHERE transno = 'T0000005' AND prodcode = 'P00005'),
    'The deleted March 10 price must not replace the active February price.');

SELECT pg_temp.check(7, 'preserves eligible unit price but has NULL amount for NULL quantity',
    COALESCE(
        (SELECT unit_price = 5.50 AND line_amount IS NULL
         FROM public.sales_line_amounts_active
         WHERE transno = 'T0000009' AND prodcode = 'P00009'),
        false
    ),
    'Unit price is known even though NULL quantity makes the line amount incomplete.');

SELECT pg_temp.check(8, 'reconciles multiple active lines using exact decimal totals',
    (SELECT transaction_total = 47.02
     FROM public.sales_transaction_totals_active
     WHERE transno = 'T0000012'),
    '3.00 × 12.34 + 4.00 × 2.50 = 47.02.');

SELECT pg_temp.check(9, 'makes a mixed transaction incomplete instead of returning a partial sum',
    (SELECT transaction_total IS NULL
     FROM public.sales_transaction_totals_active
     WHERE transno = 'T0000016')
    AND (SELECT count(*) = 3 AND count(*) FILTER (WHERE line_amount IS NULL) = 2
         FROM public.sales_line_amounts_active WHERE transno = 'T0000016'),
    'A valid 10.00 line cannot mask missing-price and NULL-quantity lines.');

SELECT pg_temp.check(10, 'keeps an all-unpriced transaction incomplete',
    (SELECT transaction_total IS NULL
     FROM public.sales_transaction_totals_active
     WHERE transno = 'T0000017')
    AND (SELECT count(*) FILTER (WHERE line_amount IS NULL) = 2
         FROM public.sales_line_amounts_active WHERE transno = 'T0000017'),
    'Two incomplete active lines do not become a zero total.');

SELECT pg_temp.check(11, 'excludes a soft-deleted line from rows and totals',
    (SELECT count(*) = 1
     FROM public.sales_line_amounts_active WHERE transno = 'T0000013')
    AND (SELECT transaction_total = 2.50
         FROM public.sales_transaction_totals_active WHERE transno = 'T0000013')
    AND NOT EXISTS (SELECT 1 FROM public.sales_line_amounts_active WHERE transno = 'T0000014')
    AND NOT EXISTS (SELECT 1 FROM public.sales_transaction_totals_active WHERE transno = 'T0000014')
    AND NOT EXISTS (SELECT 1 FROM public.sales_line_amounts_active WHERE transno = 'T0000006')
    AND (SELECT transaction_total = 0.00
         FROM public.sales_transaction_totals_active WHERE transno = 'T0000006')
    AND (SELECT is_deleted FROM public.product WHERE prodcode = 'P00006'),
    'Only the active 2.00 × 1.25 line contributes; deleted details and sales are absent, and the deleted Product has no active detail.');

SELECT pg_temp.check(12, 'treats zero quantity with an eligible price as a valid zero amount',
    (SELECT unit_price = 6.25 AND line_amount = 0.00
     FROM public.sales_line_amounts_active
     WHERE transno = 'T0000010' AND prodcode = 'P00010')
    AND (SELECT transaction_total = 0.00
         FROM public.sales_transaction_totals_active WHERE transno = 'T0000010'),
    'Zero quantity is distinct from a missing price or NULL quantity.');

SELECT pg_temp.check(13, 'preserves exact decimal multiplication for one line',
    (SELECT unit_price = 12.34 AND line_amount = 37.02
     FROM public.sales_line_amounts_active
     WHERE transno = 'T0000011' AND prodcode = 'P00011'),
   '3.00 × 12.34 = 37.02 without floating-point arithmetic.');

SELECT pg_temp.check(14, 'returns 0.00 for an active sale with no active lines',
    (SELECT transaction_total = 0.00
     FROM public.sales_transaction_totals_active WHERE transno = 'T0000015'),
    'Guide §3.6 shows deleted T-004 at $0.00; the prototype sums active details from zero.');

SELECT pg_temp.check(15, 'does not grant calculation views to API roles before Sales authorization',
    NOT has_table_privilege('anon', 'public.sales_line_amounts_active', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.sales_line_amounts_active', 'SELECT')
    AND NOT has_table_privilege('anon', 'public.sales_transaction_totals_active', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.sales_transaction_totals_active', 'SELECT')
    AND NOT has_table_privilege('service_role', 'public.sales_line_amounts_active', 'SELECT')
    AND NOT has_table_privilege('service_role', 'public.sales_transaction_totals_active', 'SELECT'),
    'Anon, authenticated, and service_role receive no view access until Sales authorization is implemented.');

DO $$
DECLARE
    v_failed integer;
    v_result record;
BEGIN
    FOR v_result IN SELECT * FROM pg_temp._s4_dba_01_results ORDER BY id LOOP
        RAISE NOTICE '% %: %',
            CASE WHEN v_result.ok THEN 'PASS' ELSE 'FAIL' END,
            v_result.id,
            v_result.name;
        IF NOT v_result.ok THEN
            RAISE NOTICE '  %', v_result.detail;
        END IF;
    END LOOP;

    SELECT count(*) INTO v_failed FROM pg_temp._s4_dba_01_results WHERE NOT ok;
    IF v_failed > 0 THEN
        RAISE EXCEPTION '% S4-DBA-01 SQL test(s) failed.', v_failed;
    END IF;
END
$$;

ROLLBACK;
