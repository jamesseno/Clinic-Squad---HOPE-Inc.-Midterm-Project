-- DISPOSABLE-ONLY: nextval is not rolled back. Use a fresh local database named
-- s4_dev01_disposable over a Unix socket; ROLLBACK removes fixtures, not sequence use.
-- Run in a fresh disposable database; sequence calls themselves are non-transactional.

DO $$
BEGIN
    IF pg_catalog.current_database() <> 's4_dev01_disposable'
       OR pg_catalog.inet_server_addr() IS NOT NULL THEN
        RAISE EXCEPTION 'Sales sequence tests require the dedicated local disposable database.';
    END IF;
END
$$;

BEGIN;

CREATE TEMP TABLE _s4_dev_01_sequence_results (
    id integer PRIMARY KEY,
    name text NOT NULL,
    ok boolean NOT NULL,
    detail text NOT NULL
);

CREATE OR REPLACE FUNCTION pg_temp.check_sales_sequence(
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
    INSERT INTO pg_temp._s4_dev_01_sequence_results (id, name, ok, detail)
    VALUES (p_id, p_name, p_ok, p_detail)
    ON CONFLICT (id) DO UPDATE
    SET name = EXCLUDED.name,
        ok = EXCLUDED.ok,
        detail = EXCLUDED.detail;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.check_sales_sequence(integer, text, boolean, text)
    TO authenticated;

INSERT INTO auth.users (id, email)
VALUES ('22222222-0000-4000-8000-000000000951', 's4-sequence-add-sale@hope.example');
INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status, is_blocked)
SELECT '22222222-0000-4000-8000-000000000951', 's4-sequence-add-sale@hope.example',
       'Sequence', 'Creator', role_id, 'active', false
FROM public.app_role WHERE role_code = 'user';
INSERT INTO public.user_permission (user_id, right_id)
SELECT '22222222-0000-4000-8000-000000000951', right_id
FROM public.rights_catalog WHERE right_code = 'add_sale' AND is_active;

ALTER SEQUENCE public.sales_transno_seq RESTART WITH 999999;
SET LOCAL request.jwt.claims =
    '{"sub":"22222222-0000-4000-8000-000000000951","email":"s4-sequence-add-sale@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $$
DECLARE
    v_last_transno varchar;
    v_exhaustion_rejected boolean := false;
BEGIN
    SELECT created.transno
      INTO v_last_transno
      FROM public.create_sale('2011-01-01', 'C0001', '00005') AS created;
    PERFORM set_config('s4_dev01.last_transno', v_last_transno, true);
    BEGIN
        PERFORM 1 FROM public.create_sale('2011-01-01', 'C0001', '00005');
    EXCEPTION WHEN sequence_generator_limit_exceeded THEN
        v_exhaustion_rejected := true;
    END;
    PERFORM pg_temp.check_sales_sequence(
        1,
        'Sequence returns the final six-digit ID then fails without cycling',
        v_last_transno = 'TR999999' AND v_exhaustion_rejected,
        pg_catalog.format('last returned transno=%s exhaustion rejected=%s',
                          v_last_transno, v_exhaustion_rejected)
    );
END
$$;
RESET ROLE;

SELECT pg_temp.check_sales_sequence(
    2,
    'Exhaustion leaves only the final Sale and one UID audit row',
    (SELECT last_value = 999999 AND is_called FROM public.sales_transno_seq)
    AND (SELECT count(*) = 1 FROM public.sales WHERE transno = 'TR999999')
    AND (SELECT count(*) = 1 FROM public.audit_log
         WHERE table_name = 'sales' AND record_key = 'TR999999'
           AND action = 'ADD'
           AND action_by = '22222222-0000-4000-8000-000000000951'),
    'The exhausted second call wrote neither a wrapped ID nor a second Sale/audit row.'
);

SELECT id, name, ok, detail
FROM pg_temp._s4_dev_01_sequence_results
ORDER BY id;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_temp._s4_dev_01_sequence_results WHERE NOT ok) THEN
        RAISE EXCEPTION 'S4-DEV-01 Sales sequence exhaustion tests failed.';
    END IF;
END
$$;

ROLLBACK;
