-- S4-DEV-07 issue #64 Sale lifecycle and authorized status/stamp view.
-- Run after all migrations and seed.sql in a disposable database. Rolls back.

BEGIN;

CREATE TEMP TABLE pg_temp._s4_dev_07_results (
    id integer PRIMARY KEY,
    test_name text NOT NULL,
    ok boolean NOT NULL,
    detail text NOT NULL
);

CREATE TEMP TABLE pg_temp._s4_dev_07_transitions (
    label text PRIMARY KEY,
    transno varchar NOT NULL,
    is_deleted boolean NOT NULL,
    stamp text
);

CREATE OR REPLACE FUNCTION pg_temp.check_lifecycle(
    p_id integer,
    p_name text,
    p_ok boolean,
    p_detail text
)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO pg_temp._s4_dev_07_results (id, test_name, ok, detail)
    VALUES (p_id, p_name, COALESCE(p_ok, false), p_detail);
END
$$;

CREATE OR REPLACE FUNCTION pg_temp.lifecycle_error(p_transno varchar, p_deleted boolean)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
    v_sqlstate text;
BEGIN
    PERFORM 1 FROM public.set_sale_deleted(p_transno, p_deleted);
    RETURN '00000';
EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    RETURN v_sqlstate;
END
$$;

CREATE OR REPLACE FUNCTION pg_temp.admin_list_error(p_include_deleted boolean)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
    v_sqlstate text;
BEGIN
    PERFORM 1 FROM public.sales_admin_list_page(NULL, 50, 0, p_include_deleted);
    RETURN '00000';
EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    RETURN v_sqlstate;
END
$$;

INSERT INTO auth.users (id, email)
VALUES
    ('aaaaaaaa-0000-4000-8000-000000000064', 's4-dev-07-admin@hope.example'),
    ('aaaaaaaa-0000-4000-8000-000000000065', 's4-dev-07-user@hope.example')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status, is_blocked)
SELECT u.id, u.email, 'Sprint', 'Lifecycle', r.role_id, 'active', false
FROM auth.users AS u
CROSS JOIN public.app_role AS r
WHERE (u.id = 'aaaaaaaa-0000-4000-8000-000000000064' AND r.role_code = 'admin')
   OR (u.id = 'aaaaaaaa-0000-4000-8000-000000000065' AND r.role_code = 'user')
ON CONFLICT (id) DO UPDATE
SET role_id = EXCLUDED.role_id,
    account_status = EXCLUDED.account_status,
    is_blocked = EXCLUDED.is_blocked;

INSERT INTO public.user_permission (user_id, right_id)
SELECT 'aaaaaaaa-0000-4000-8000-000000000064'::uuid, rc.right_id
FROM public.rights_catalog AS rc
WHERE rc.right_code = ANY (ARRAY[
    'add_customer', 'delete_customer', 'add_product', 'add_price', 'add_sale',
    'add_sale_detail', 'delete_sale_detail', 'add_payment', 'delete_payment',
    'view_sale_detail', 'delete_sale'
]::text[])
ON CONFLICT (user_id, right_id) DO UPDATE
SET is_deleted = false,
    deleted_at = NULL;

INSERT INTO public.user_permission (user_id, right_id)
SELECT 'aaaaaaaa-0000-4000-8000-000000000065'::uuid, rc.right_id
FROM public.rights_catalog AS rc
WHERE rc.right_code = ANY (ARRAY['view_sale_detail', 'delete_sale']::text[])
ON CONFLICT (user_id, right_id) DO UPDATE
SET is_deleted = false,
    deleted_at = NULL;

SET LOCAL request.jwt.claims =
    '{"sub":"aaaaaaaa-0000-4000-8000-000000000064","email":"s4-dev-07-admin@hope.example","role":"authenticated"}';

INSERT INTO public.customer (custno, custname, address, payterm)
VALUES
    ('C6401', 'S4 DEV07 A', 'Local test only', 'COD'),
    ('C6402', 'S4 DEV07 B', 'Local test only', 'COD');
INSERT INTO public.employee (empno, lastname, firstname, gender, birthdate, hiredate)
VALUES ('E6401', 'Lifecycle', 'Test', 'F', DATE '1990-01-01', DATE '2000-01-01');
INSERT INTO public.product (prodcode, description, unit)
VALUES ('P64001', 'S4 DEV07 lifecycle', 'ea');
INSERT INTO public.pricehist (prodcode, effdate, unitprice)
VALUES ('P64001', '2026-01-01', 10.00);

INSERT INTO public.sales (transno, salesdate, custno, empno)
VALUES
    ('TR640001', DATE '2026-03-15', 'C6401', 'E6401'),
    ('TR640002', DATE '2026-03-15', 'C6401', 'E6401'),
    ('TR640003', DATE '2026-03-15', 'C6401', 'E6401'),
    ('TR640005', DATE '2026-03-15', 'C6401', 'E6401');

INSERT INTO public.salesdetail (transno, prodcode, quantity)
VALUES
    ('TR640002', 'P64001', 1.00),
    ('TR640003', 'P64001', 1.00);
INSERT INTO public.payment (orno, paydate, amount, transno)
VALUES ('OR640003', DATE '2026-03-16', 1.00, 'TR640003');

SELECT pg_temp.check_lifecycle(
    1,
    'Sale rows cannot be updated directly by API roles',
    NOT has_table_privilege('authenticated', 'public.sales', 'UPDATE')
    AND has_function_privilege(
        'authenticated',
        'public.set_sale_deleted(character varying,boolean)',
        'EXECUTE'
    )
    AND has_function_privilege(
        'authenticated',
        'public.sales_admin_list_page(text,integer,integer,boolean)',
        'EXECUTE'
    ),
    'Sale state changes are routed through the authorized RPC.'
);

INSERT INTO pg_temp._s4_dev_07_transitions
SELECT 'delete', transno, is_deleted, stamp
FROM public.set_sale_deleted('TR640001', true);

SELECT pg_temp.check_lifecycle(
    2,
    'Soft-delete changes status and stamps the actor',
    (SELECT is_deleted AND stamp LIKE 'DELETE %'
     FROM pg_temp._s4_dev_07_transitions WHERE label = 'delete')
    AND EXISTS (
        SELECT 1 FROM public.audit_log
        WHERE table_name = 'sales'
          AND action = 'DELETE'
          AND record_key = 'TR640001'
          AND action_by = 's4-dev-07-admin@hope.example'
    ),
    'The Sale remains in the table with DELETE stamp and JWT actor attribution.'
);

INSERT INTO pg_temp._s4_dev_07_transitions
SELECT 'restore', transno, is_deleted, stamp
FROM public.set_sale_deleted('TR640001', false);

SELECT pg_temp.check_lifecycle(
    3,
    'Restore changes status and stamps the actor',
    (SELECT NOT is_deleted AND stamp LIKE 'RESTORE %'
     FROM pg_temp._s4_dev_07_transitions WHERE label = 'restore')
    AND EXISTS (
        SELECT 1 FROM public.audit_log
        WHERE table_name = 'sales'
          AND action = 'RESTORE'
          AND record_key = 'TR640001'
          AND action_by = 's4-dev-07-admin@hope.example'
    ),
    'Restoring the Sale is explicit and auditable.'
);

SELECT pg_temp.check_lifecycle(
    4,
    'Active detail and payment children block parent soft-delete',
    pg_temp.lifecycle_error('TR640002', true) = 'P0001'
    AND pg_temp.lifecycle_error('TR640003', true) = 'P0001'
    AND NOT EXISTS (
        SELECT 1 FROM public.sales
        WHERE transno IN ('TR640002', 'TR640003') AND is_deleted
    ),
    'The parent remains active when either active child type exists.'
);

UPDATE public.sales SET is_deleted = true WHERE transno = 'TR640005';

SELECT pg_temp.check_lifecycle(
    5,
    'Admin list shows status and stamp, and inactive rows are filterable',
    (SELECT is_deleted AND stamp LIKE 'DELETE %'
     FROM public.sales_admin_list_page(NULL, 50, 0, true)
     WHERE transno = 'TR640005')
    AND NOT EXISTS (
        SELECT 1 FROM public.sales_admin_list_page(NULL, 50, 0, false)
        WHERE transno = 'TR640005'
    ),
    'Only the Admin list can include inactive rows; active-only mode excludes them.'
);

SELECT pg_temp.check_lifecycle(
    6,
    'Rejects repeated lifecycle transitions',
    pg_temp.lifecycle_error('TR640005', true) = 'P0002',
    'A Sale already in the requested state is reported as a conflict.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"aaaaaaaa-0000-4000-8000-000000000065","email":"s4-dev-07-user@hope.example","role":"authenticated"}';

SELECT pg_temp.check_lifecycle(
    7,
    'A regular User cannot list or change inactive Sale state even with grants',
    pg_temp.admin_list_error(true) = '42501'
    AND pg_temp.lifecycle_error('TR640005', false) = '42501',
    'The database requires both the delete right and an administrative role.'
);

SELECT id, test_name, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS result, detail
FROM pg_temp._s4_dev_07_results
ORDER BY id;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_temp._s4_dev_07_results WHERE NOT ok)
       OR (SELECT count(*) FROM pg_temp._s4_dev_07_results) <> 7 THEN
        RAISE EXCEPTION 'S4-DEV-07 Sale lifecycle tests failed.';
    END IF;
END
$$;

ROLLBACK;
