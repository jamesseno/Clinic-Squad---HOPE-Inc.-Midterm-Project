-- Require the unintegrated DB06 audit and parent/child protections first.
DO $$
BEGIN
    IF pg_catalog.to_regprocedure('app_private.trg_audit_log()') IS NULL
       OR pg_catalog.to_regprocedure('app_private.trg_check_children()') IS NULL
       OR pg_catalog.to_regprocedure('app_private.guard_active_child_parent()') IS NULL
       OR NOT EXISTS (
           SELECT 1 FROM pg_catalog.pg_trigger
           WHERE tgrelid = 'public.sales'::regclass
             AND tgname = 'sales_biu_parent_check'
             AND NOT tgisinternal
       )
       OR NOT EXISTS (
           SELECT 1 FROM pg_catalog.pg_trigger
           WHERE tgrelid = 'public.customer'::regclass
             AND tgname = 'customer_zz_parent_delete_isolation_guard'
             AND NOT tgisinternal
       )
       OR NOT EXISTS (
           SELECT 1 FROM pg_catalog.pg_trigger
           WHERE tgrelid = 'public.employee'::regclass
             AND tgname = 'employee_zz_parent_delete_isolation_guard'
             AND NOT tgisinternal
       )
       OR NOT EXISTS (
           SELECT 1 FROM pg_catalog.pg_trigger
           WHERE tgrelid = 'public.sales'::regclass
             AND tgname = 'sales_biu_stamp'
             AND NOT tgisinternal
       ) THEN
        RAISE EXCEPTION 'Apply the DB06 audit and parent/child guard migrations before Sales creation.';
    END IF;
END;
$$;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE
    ON TABLE public.sales FROM PUBLIC, anon, authenticated, service_role;
DO $$
DECLARE
    v_columns text;
BEGIN
    SELECT pg_catalog.string_agg(pg_catalog.quote_ident(a.attname), ', ' ORDER BY a.attnum)
      INTO v_columns
      FROM pg_catalog.pg_attribute AS a
     WHERE a.attrelid = 'public.sales'::regclass
       AND a.attnum > 0
       AND NOT a.attisdropped;

    IF v_columns IS NOT NULL THEN
        EXECUTE pg_catalog.format(
            'REVOKE INSERT (%s) ON TABLE public.sales FROM PUBLIC, anon, authenticated, service_role',
            v_columns
        );
        EXECUTE pg_catalog.format(
            'REVOKE UPDATE (%s) ON TABLE public.sales FROM PUBLIC, anon, authenticated, service_role',
            v_columns
        );
    END IF;
END;
$$;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE
    ON public.audit_log FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE
    v_max_suffix bigint;
    v_last_value bigint;
    v_is_called boolean;
BEGIN
    LOCK TABLE public.sales IN ACCESS EXCLUSIVE MODE;

    IF pg_catalog.to_regclass('public.sales_transno_seq') IS NULL THEN
        CREATE SEQUENCE public.sales_transno_seq
            AS integer
            MINVALUE 1
            MAXVALUE 999999
            START WITH 1
            INCREMENT BY 1
            NO CYCLE;
    END IF;

    SELECT max(pg_catalog.substr(s.transno, 3)::bigint)
      INTO v_max_suffix
      FROM public.sales AS s
     WHERE s.transno ~ '^TR[0-9]{6}$';

    EXECUTE 'SELECT last_value, is_called FROM public.sales_transno_seq'
       INTO v_last_value, v_is_called;
    IF v_last_value > 999999 THEN
        RAISE EXCEPTION 'Sales transaction sequence exceeds the six-digit namespace; refusing to rewind it.';
    END IF;

    -- Expand the ceiling before advancing any legacy value into the canonical range.
    ALTER SEQUENCE public.sales_transno_seq MAXVALUE 999999;
    IF v_last_value < 1 THEN
        PERFORM pg_catalog.setval('public.sales_transno_seq'::regclass, 1, false);
        v_last_value := 1;
        v_is_called := false;
    END IF;
    IF v_max_suffix > 0
       AND (v_last_value < v_max_suffix
            OR (v_last_value = v_max_suffix AND NOT v_is_called)) THEN
        PERFORM pg_catalog.setval(
            'public.sales_transno_seq'::regclass,
            v_max_suffix,
            true
        );
    END IF;

    -- START changes only the sequence's recorded start; it does not restart its current value.
    ALTER SEQUENCE public.sales_transno_seq
        START WITH 1
        INCREMENT BY 1
        MINVALUE 1
        MAXVALUE 999999
        NO CYCLE;
END;
$$;
REVOKE ALL ON SEQUENCE public.sales_transno_seq
    FROM PUBLIC, anon, authenticated, service_role;

-- The base stamp trigger uses unqualified public.audit_stamp(); the RPC has an empty search_path.
CREATE OR REPLACE FUNCTION app_private.trg_sales_set_stamp()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_action text;
BEGIN
    IF TG_OP = 'INSERT' THEN
        v_action := 'ADD';
    ELSIF (pg_catalog.to_jsonb(OLD) - 'stamp') = (pg_catalog.to_jsonb(NEW) - 'stamp') THEN
        NEW.stamp := OLD.stamp;
        RETURN NEW;
    ELSIF NOT OLD.is_deleted AND NEW.is_deleted THEN
        v_action := 'DELETE';
    ELSIF OLD.is_deleted AND NOT NEW.is_deleted THEN
        v_action := 'RESTORE';
    ELSE
        v_action := 'EDIT';
    END IF;

    NEW.stamp := v_action || ' ' || public.audit_user() || ' ' ||
        pg_catalog.to_char(
            pg_catalog.now() AT TIME ZONE 'Asia/Manila',
            'YYYY-MM-DD HH12:MI AM'
        );
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION app_private.trg_sales_set_stamp()
    FROM PUBLIC, anon, authenticated, service_role;

-- DB06's generic audit actor prefers email; Sales ADD rows use the JWT subject.
CREATE OR REPLACE FUNCTION app_private.trg_sales_insert_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor uuid;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'A signed-in actor is required for Sales audit.'
            USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.audit_log (
        table_name, action, record_key, old_values, new_values, action_by
    )
    VALUES (
        'sales', 'ADD', NEW.transno, NULL, pg_catalog.to_jsonb(NEW), v_actor::text
    );
    RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION app_private.trg_sales_insert_audit()
    FROM PUBLIC, anon, authenticated, service_role;

-- Replace the combined trigger only for Sales INSERT; keep its generic UPDATE audit.
DROP TRIGGER IF EXISTS sales_biu_stamp ON public.sales;
CREATE TRIGGER sales_biu_stamp
    BEFORE INSERT OR UPDATE ON public.sales
    FOR EACH ROW EXECUTE FUNCTION app_private.trg_sales_set_stamp();
DROP TRIGGER IF EXISTS sales_aiu_audit ON public.sales;
DROP TRIGGER IF EXISTS sales_ai_audit ON public.sales;
DROP TRIGGER IF EXISTS sales_au_audit ON public.sales;
CREATE TRIGGER sales_ai_audit
    AFTER INSERT ON public.sales
    FOR EACH ROW EXECUTE FUNCTION app_private.trg_sales_insert_audit();
CREATE TRIGGER sales_au_audit
    AFTER UPDATE ON public.sales
    FOR EACH ROW EXECUTE FUNCTION app_private.trg_audit_log('transno');

CREATE OR REPLACE FUNCTION public.create_sale(
    p_salesdate date,
    p_custno varchar,
    p_empno varchar
)
RETURNS TABLE (transno varchar)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_custno text;
    v_empno text;
    v_transno varchar(8);
    v_number bigint;
BEGIN
    IF auth.uid() IS NULL OR NOT app_private.has_right('add_sale') THEN
        RAISE EXCEPTION 'You do not have access to create sales.'
            USING ERRCODE = '42501';
    END IF;
    IF p_salesdate IS NULL
       OR p_custno IS NULL OR pg_catalog.btrim(p_custno) = ''
       OR p_empno IS NULL OR pg_catalog.btrim(p_empno) = '' THEN
        RAISE EXCEPTION 'Sales Date, customer, and employee are required.'
            USING ERRCODE = '22023';
    END IF;

    v_custno := pg_catalog.upper(pg_catalog.btrim(p_custno));
    v_empno := pg_catalog.btrim(p_empno);
    IF pg_catalog.char_length(v_custno) > 5 OR pg_catalog.char_length(v_empno) > 5 THEN
        RAISE EXCEPTION 'Customer and employee codes must be at most five characters.'
            USING ERRCODE = '22023';
    END IF;

    -- Locks serialize the active/date check with concurrent parent soft-deletes.
    PERFORM 1
    FROM public.customer AS c
    WHERE c.custno = v_custno
      AND NOT c.is_deleted
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Selected customer is not active.'
            USING ERRCODE = '23503';
    END IF;

    PERFORM 1
    FROM public.employee AS e
    WHERE e.empno = v_empno
      AND NOT e.is_deleted
      AND e.hiredate IS NOT NULL
      AND e.hiredate <= p_salesdate
      AND (e.sepdate IS NULL OR e.sepdate > p_salesdate)
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Selected employee is not eligible for this Sales Date.'
            USING ERRCODE = '23503';
    END IF;

    BEGIN
        v_number := pg_catalog.nextval('public.sales_transno_seq'::regclass);
    EXCEPTION WHEN sequence_generator_limit_exceeded THEN
        RAISE EXCEPTION 'Sales transaction number space is exhausted.'
            USING ERRCODE = '2200H';
    END;

    v_transno := 'TR' || pg_catalog.lpad(v_number::text, 6, '0');
    INSERT INTO public.sales (transno, salesdate, custno, empno)
    VALUES (v_transno, p_salesdate, v_custno, v_empno);

    transno := v_transno;
    RETURN NEXT;
END
$$;

REVOKE ALL ON FUNCTION public.create_sale(date, varchar, varchar)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_sale(date, varchar, varchar)
    TO authenticated;
