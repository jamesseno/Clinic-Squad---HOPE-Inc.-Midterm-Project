-- This integrity check must see child rows even when the caller cannot.
DO $$
BEGIN
    IF to_regprocedure('app_private.trg_check_children()') IS NULL THEN
        IF to_regprocedure('public.trg_check_children()') IS NULL THEN
            RAISE EXCEPTION 'Expected public.trg_check_children() from the base migration.';
        END IF;

        EXECUTE 'ALTER FUNCTION public.trg_check_children() SET SCHEMA app_private';
    ELSIF to_regprocedure('public.trg_check_children()') IS NOT NULL THEN
        RAISE EXCEPTION 'Both public and app_private child-check functions exist; inspect before continuing.';
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.trg_check_children() RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
    v_n           INT := 0;
    v_key_column  TEXT;
    v_parent_key  TEXT;
    v_locked      BOOLEAN;
BEGIN
    IF NOT (NEW.is_deleted AND NOT OLD.is_deleted) THEN
        RETURN NEW;
    END IF;

    v_key_column := CASE TG_TABLE_NAME
        WHEN 'employee' THEN 'empno'
        WHEN 'department' THEN 'deptcode'
        WHEN 'job' THEN 'jobcode'
        WHEN 'customer' THEN 'custno'
        WHEN 'sales' THEN 'transno'
        WHEN 'product' THEN 'prodcode'
        ELSE NULL
    END;

    IF v_key_column IS NOT NULL THEN
        -- Upgrade the parent's initial NO KEY UPDATE lock before counting; child guards use KEY SHARE.
        v_parent_key := to_jsonb(OLD) ->> v_key_column;
        EXECUTE format(
            'SELECT true FROM public.%I WHERE %I = $1 FOR UPDATE',
            TG_TABLE_NAME, v_key_column
        ) INTO v_locked USING v_parent_key::varchar;
    END IF;

    CASE TG_TABLE_NAME
        WHEN 'employee' THEN
            SELECT count(*) INTO v_n FROM (
                SELECT 1 FROM public.jobhistory WHERE empno = OLD.empno AND NOT is_deleted
                UNION ALL
                SELECT 1 FROM public.sales WHERE empno = OLD.empno AND NOT is_deleted
            ) AS active_children;
        WHEN 'department' THEN
            SELECT count(*) INTO v_n FROM public.jobhistory
             WHERE deptcode = OLD.deptcode AND NOT is_deleted;
        WHEN 'job' THEN
            SELECT count(*) INTO v_n FROM public.jobhistory
             WHERE jobcode = OLD.jobcode AND NOT is_deleted;
        WHEN 'customer' THEN
            SELECT count(*) INTO v_n FROM public.sales
             WHERE custno = OLD.custno AND NOT is_deleted;
        WHEN 'sales' THEN
            SELECT count(*) INTO v_n FROM (
                SELECT 1 FROM public.salesdetail WHERE transno = OLD.transno AND NOT is_deleted
                UNION ALL
                SELECT 1 FROM public.payment WHERE transno = OLD.transno AND NOT is_deleted
            ) AS active_children;
        WHEN 'product' THEN
            SELECT count(*) INTO v_n FROM (
                SELECT 1 FROM public.salesdetail WHERE prodcode = OLD.prodcode AND NOT is_deleted
                UNION ALL
                SELECT 1 FROM public.pricehist WHERE prodcode = OLD.prodcode AND NOT is_deleted
            ) AS active_children;
        ELSE
            NULL;
    END CASE;

    IF v_n > 0 THEN
        RAISE EXCEPTION 'Cannot delete % row: active related records still exist.', TG_TABLE_NAME;
    END IF;
    RETURN NEW;
END;
$$;

COMMENT ON FUNCTION app_private.trg_check_children() IS
    'Internal soft-delete guard that upgrades the parent lock before counting children across RLS boundaries.';

REVOKE ALL ON FUNCTION app_private.trg_check_children() FROM PUBLIC, anon, authenticated, service_role;
