-- S4-DBA-05 / issue #59: Sales soft-delete rules with active children.
-- DISPOSABLE-ONLY: PostgreSQL 17.11 over a Unix socket with TCP disabled.
-- Requires main + seed, HR access, and the DB06 (#244) audit/child-guard chain.
-- Fixtures and mutations roll back; audit sequences may advance, so never use hosted data.

DO $$
BEGIN
    IF pg_catalog.current_database() <> 's4_dba05_disposable'
       OR pg_catalog.inet_server_addr() IS NOT NULL
       OR pg_catalog.current_setting('server_version') <> '17.11' THEN
        RAISE EXCEPTION 'S4-DBA-05 tests require the dedicated local PostgreSQL 17.11 Unix-socket database.';
    END IF;
END
$$;

BEGIN;

CREATE TEMP TABLE pg_temp._s4_dba05_results (
    id integer PRIMARY KEY,
    name text NOT NULL,
    ok boolean NOT NULL,
    detail text NOT NULL
);

CREATE OR REPLACE FUNCTION pg_temp.check_delete_rule(
    p_id integer,
    p_name text,
    p_ok boolean,
    p_detail text
)
RETURNS void
LANGUAGE sql
AS $$
    INSERT INTO pg_temp._s4_dba05_results (id, name, ok, detail)
    VALUES (p_id, p_name, p_ok, p_detail)
    ON CONFLICT (id) DO UPDATE
    SET name = EXCLUDED.name,
        ok = EXCLUDED.ok,
        detail = EXCLUDED.detail;
$$;

CREATE OR REPLACE FUNCTION pg_temp.capture_statement(p_statement text)
RETURNS TABLE (error_code text, error_message text)
LANGUAGE plpgsql
AS $$
BEGIN
    BEGIN
        EXECUTE p_statement;
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS
            error_code = RETURNED_SQLSTATE,
            error_message = MESSAGE_TEXT;
        RETURN NEXT;
        RETURN;
    END;
    error_code := NULL;
    error_message := NULL;
    RETURN NEXT;
END
$$;

INSERT INTO auth.users (id, email)
VALUES ('eeeeeeee-0000-4000-8000-000000000059', 's4-dba05-fixture@hope.example')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status, is_blocked)
SELECT 'eeeeeeee-0000-4000-8000-000000000059', 's4-dba05-fixture@hope.example',
       'Delete Rule', 'Fixture', role_id, 'active', false
FROM public.app_role
WHERE role_code = 'superadmin'
ON CONFLICT (id) DO UPDATE
SET role_id = EXCLUDED.role_id,
    account_status = 'active',
    is_blocked = false;

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000059","email":"s4-dba05-fixture@hope.example","role":"authenticated"}';

INSERT INTO public.customer (custno, custname, address, payterm)
VALUES
    ('C5901', 'Delete Test A', 'Disposable fixture', 'COD'),
    ('C5902', 'Delete Test B', 'Disposable fixture', 'COD');
INSERT INTO public.employee (empno, lastname, firstname, gender, birthdate, hiredate)
VALUES
    ('E5901', 'Fixture', 'Employee', 'F', DATE '1990-01-01', DATE '2000-01-01'),
    ('E5902', 'Restore', 'Employee', 'F', DATE '1990-01-01', DATE '2000-01-01');
INSERT INTO public.product (prodcode, description, unit)
VALUES ('P59001', 'Delete guard fixture', 'ea');

INSERT INTO public.sales (transno, salesdate, custno, empno)
VALUES
    ('S5900001', DATE '2026-03-15', 'C5901', 'E5901'),
    ('S5900002', DATE '2026-03-15', 'C5901', 'E5901'),
    ('S5900003', DATE '2026-03-15', 'C5901', 'E5901'),
    ('S5900004', DATE '2026-03-15', 'C5901', 'E5901'),
    ('S5900005', DATE '2026-03-15', 'C5901', 'E5901'),
    ('S5900006', DATE '2026-03-15', 'C5901', 'E5901'),
    ('S5900007', DATE '2026-03-15', 'C5901', 'E5901'),
    ('S5900008', DATE '2026-03-15', 'C5902', 'E5901'),
    ('S5900009', DATE '2026-03-15', 'C5901', 'E5902');

INSERT INTO public.salesdetail (transno, prodcode, quantity)
VALUES
    ('S5900002', 'P59001', 1.00),
    ('S5900004', 'P59001', 1.00),
    ('S5900005', 'P59001', 1.00),
    ('S5900006', 'P59001', 1.00),
    ('S5900007', 'P59001', 1.00);

INSERT INTO public.payment (orno, paydate, amount, transno)
VALUES
    ('R5900003', DATE '2026-03-16', 1.00, 'S5900003'),
    ('R5900004', DATE '2026-03-16', 1.00, 'S5900004'),
    ('R5900005', DATE '2026-03-16', 1.00, 'S5900005'),
    ('R5900006', DATE '2026-03-16', 1.00, 'S5900006'),
    ('R5900007', DATE '2026-03-16', 1.00, 'S5900007');

UPDATE public.salesdetail
SET is_deleted = true
WHERE transno IN ('S5900005', 'S5900007');
UPDATE public.payment
SET is_deleted = true
WHERE orno IN ('R5900005', 'R5900006', 'R5900007');

UPDATE public.sales SET is_deleted = true WHERE transno = 'S5900001';
SELECT pg_temp.check_delete_rule(
    1,
    'A Sale with no children can be soft-deleted',
    (SELECT is_deleted FROM public.sales WHERE transno = 'S5900001'),
    'The Sale remains in history with its inactive flag set.'
);

SELECT pg_temp.check_delete_rule(
    2,
    'An active SaleDetail blocks parent soft-delete with P0001',
    COALESCE((
        SELECT error_code = 'P0001'
           AND error_message = 'Cannot delete sales row: active related records still exist.'
        FROM pg_temp.capture_statement(
            'UPDATE public.sales SET is_deleted = true WHERE transno = ''S5900002'''
        )
    ), false),
    'Active details block soft-delete regardless of the caller-visible child list.'
);

SELECT pg_temp.check_delete_rule(
    3,
    'An active Payment blocks parent soft-delete with P0001',
    COALESCE((
        SELECT error_code = 'P0001'
           AND error_message = 'Cannot delete sales row: active related records still exist.'
        FROM pg_temp.capture_statement(
            'UPDATE public.sales SET is_deleted = true WHERE transno = ''S5900003'''
        )
    ), false),
    'Active receipts block soft-delete and remain linked.'
);

SELECT pg_temp.check_delete_rule(
    4,
    'Active details and payments together block parent soft-delete',
    COALESCE((
        SELECT error_code = 'P0001'
           AND error_message = 'Cannot delete sales row: active related records still exist.'
        FROM pg_temp.capture_statement(
            'UPDATE public.sales SET is_deleted = true WHERE transno = ''S5900004'''
        )
    ), false),
    'Either active child type is sufficient to block the Sale transition.'
);

UPDATE public.sales SET is_deleted = true WHERE transno = 'S5900005';
SELECT pg_temp.check_delete_rule(
    5,
    'Soft-deleted children do not block parent soft-delete',
    (SELECT is_deleted FROM public.sales WHERE transno = 'S5900005')
    AND (SELECT is_deleted FROM public.salesdetail WHERE transno = 'S5900005' AND prodcode = 'P59001')
    AND (SELECT is_deleted FROM public.payment WHERE orno = 'R5900005'),
    'Inactive children are retained and do not count as active dependencies.'
);

SELECT pg_temp.check_delete_rule(
    6,
    'A mixed active/inactive child set still blocks parent soft-delete',
    COALESCE((
        SELECT error_code = 'P0001'
        FROM pg_temp.capture_statement(
            'UPDATE public.sales SET is_deleted = true WHERE transno = ''S5900006'''
        )
    ), false)
    AND (SELECT NOT is_deleted FROM public.sales WHERE transno = 'S5900006')
    AND (SELECT NOT is_deleted FROM public.salesdetail WHERE transno = 'S5900006' AND prodcode = 'P59001')
    AND (SELECT is_deleted FROM public.payment WHERE orno = 'R5900006'),
    'The failed parent operation leaves both active and inactive children unchanged.'
);

SELECT pg_temp.check_delete_rule(
    7,
    'Rejected parent deletes leave the Sale and active children unchanged',
    NOT EXISTS (
        SELECT 1 FROM public.sales
        WHERE transno IN ('S5900002', 'S5900003', 'S5900004', 'S5900006') AND is_deleted
    )
    AND EXISTS (
        SELECT 1 FROM public.salesdetail
        WHERE transno IN ('S5900002', 'S5900004', 'S5900006') AND NOT is_deleted
    )
    AND EXISTS (
        SELECT 1 FROM public.payment
        WHERE orno IN ('R5900003', 'R5900004') AND NOT is_deleted
    ),
    'No failed transition deletes the Sale or mutates its active child records.'
);

SELECT pg_temp.check_delete_rule(
    8,
    'An active detail cannot be inserted under a soft-deleted Sale',
    COALESCE((
        SELECT error_code = '23514'
        FROM pg_temp.capture_statement(
            'INSERT INTO public.salesdetail (transno, prodcode, quantity) VALUES (''S5900001'', ''P59001'', 1.00)'
        )
    ), false)
    AND NOT EXISTS (SELECT 1 FROM public.salesdetail WHERE transno = 'S5900001'),
    'The child guard rejects active detail creation and leaves no row.'
);

SELECT pg_temp.check_delete_rule(
    9,
    'An active Payment cannot be inserted under a soft-deleted Sale',
    COALESCE((
        SELECT error_code = '23514'
        FROM pg_temp.capture_statement(
            'INSERT INTO public.payment (orno, paydate, amount, transno) VALUES (''R5900001'', DATE ''2026-03-16'', 1.00, ''S5900001'')'
        )
    ), false)
    AND NOT EXISTS (SELECT 1 FROM public.payment WHERE orno = 'R5900001'),
    'The child guard rejects receipt creation and leaves no row.'
);

UPDATE public.sales SET is_deleted = true WHERE transno = 'S5900007';
SELECT pg_temp.check_delete_rule(
    10,
    'Inactive children cannot be restored while their Sale is inactive',
    COALESCE((
        SELECT error_code = '23514'
        FROM pg_temp.capture_statement(
            'UPDATE public.salesdetail SET is_deleted = false WHERE transno = ''S5900007'' AND prodcode = ''P59001'''
        )
    ), false)
    AND COALESCE((
        SELECT error_code = '23514'
        FROM pg_temp.capture_statement(
            'UPDATE public.payment SET is_deleted = false WHERE orno = ''R5900007'''
        )
    ), false)
    AND (SELECT is_deleted FROM public.salesdetail WHERE transno = 'S5900007' AND prodcode = 'P59001')
    AND (SELECT is_deleted FROM public.payment WHERE orno = 'R5900007'),
    'Both restore attempts fail and both child rows remain inactive.'
);

UPDATE public.sales SET is_deleted = false WHERE transno = 'S5900007';
UPDATE public.salesdetail SET is_deleted = false WHERE transno = 'S5900007' AND prodcode = 'P59001';
UPDATE public.payment SET is_deleted = false WHERE orno = 'R5900007';
SELECT pg_temp.check_delete_rule(
    11,
    'Retained children can be restored after their Sale is active',
    (SELECT NOT is_deleted FROM public.sales WHERE transno = 'S5900007')
    AND (SELECT NOT is_deleted FROM public.salesdetail WHERE transno = 'S5900007' AND prodcode = 'P59001')
    AND (SELECT NOT is_deleted FROM public.payment WHERE orno = 'R5900007'),
    'Parent and child restore are explicit transitions; children are not auto-restored.'
);

UPDATE public.sales SET is_deleted = true WHERE transno = 'S5900008';
UPDATE public.customer SET is_deleted = true WHERE custno = 'C5902';
SELECT pg_temp.check_delete_rule(
    12,
    'Sale restore is rejected while its Customer is inactive',
    COALESCE((
        SELECT error_code = '23514'
        FROM pg_temp.capture_statement(
            'UPDATE public.sales SET is_deleted = false WHERE transno = ''S5900008'''
        )
    ), false)
    AND (SELECT is_deleted FROM public.sales WHERE transno = 'S5900008'),
    'The failed restore leaves the Sale inactive.'
);

UPDATE public.customer SET is_deleted = false WHERE custno = 'C5902';
UPDATE public.sales SET is_deleted = false WHERE transno = 'S5900008';
SELECT pg_temp.check_delete_rule(
    13,
    'Sale restore succeeds after its Customer is active again',
    (SELECT NOT is_deleted FROM public.customer WHERE custno = 'C5902')
    AND (SELECT NOT is_deleted FROM public.sales WHERE transno = 'S5900008'),
    'The Sale can be restored once its retained parent is active.'
);

UPDATE public.sales SET is_deleted = true WHERE transno = 'S5900009';
UPDATE public.employee SET is_deleted = true WHERE empno = 'E5902';
SELECT pg_temp.check_delete_rule(
    14,
    'Sale restore is rejected while its Employee is inactive',
    COALESCE((
        SELECT error_code = '23514'
        FROM pg_temp.capture_statement(
            'UPDATE public.sales SET is_deleted = false WHERE transno = ''S5900009'''
        )
    ), false)
    AND (SELECT is_deleted FROM public.sales WHERE transno = 'S5900009'),
    'The failed restore leaves the Sale inactive.'
);

UPDATE public.employee SET is_deleted = false WHERE empno = 'E5902';
UPDATE public.sales SET is_deleted = false WHERE transno = 'S5900009';
SELECT pg_temp.check_delete_rule(
    15,
    'Sale restore succeeds after its Employee is active again',
    (SELECT NOT is_deleted FROM public.employee WHERE empno = 'E5902')
    AND (SELECT NOT is_deleted FROM public.sales WHERE transno = 'S5900009'),
    'The Sale can be restored once its retained parent is active.'
);

SELECT id, name, ok, detail
FROM pg_temp._s4_dba05_results
ORDER BY id;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_temp._s4_dba05_results WHERE NOT ok) THEN
        RAISE EXCEPTION 'S4-DBA-05 Sales delete-rule tests failed.';
    END IF;
END
$$;

ROLLBACK;
