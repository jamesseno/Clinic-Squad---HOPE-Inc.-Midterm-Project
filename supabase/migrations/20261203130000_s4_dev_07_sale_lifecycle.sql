-- S4-DEV-07 issue #64: administrative Sales status and soft-delete operations.
DO $$
BEGIN
    IF pg_catalog.to_regprocedure('app_private.current_role_code()') IS NULL
       OR pg_catalog.to_regprocedure('app_private.has_right(text)') IS NULL
       OR pg_catalog.to_regprocedure('app_private.trg_check_children()') IS NULL
       OR pg_catalog.to_regprocedure('app_private.guard_active_child_parent()') IS NULL
       OR pg_catalog.to_regclass('public.sales_transaction_totals_active') IS NULL
       OR NOT EXISTS (
           SELECT 1 FROM pg_catalog.pg_trigger
           WHERE tgrelid = 'public.sales'::regclass
             AND tgname = 'sales_bu_check'
             AND NOT tgisinternal
       )
       OR NOT EXISTS (
           SELECT 1 FROM pg_catalog.pg_trigger
           WHERE tgrelid = 'public.sales'::regclass
             AND tgname = 'sales_biu_parent_check'
             AND NOT tgisinternal
       )
       OR NOT EXISTS (
           SELECT 1 FROM pg_catalog.pg_trigger
           WHERE tgrelid = 'public.sales'::regclass
             AND tgname = 'sales_zz_parent_delete_isolation_guard'
             AND NOT tgisinternal
       ) THEN
        RAISE EXCEPTION 'Apply the DB06 Sales parent/child guards before Sale lifecycle operations.';
    END IF;
END
$$;

CREATE FUNCTION public.sales_admin_list_page(
    p_search text,
    p_limit integer,
    p_offset integer,
    p_include_deleted boolean
)
RETURNS TABLE (
    transno varchar,
    salesdate date,
    custno varchar,
    empno varchar,
    transaction_total numeric,
    is_deleted boolean,
    stamp varchar
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_search text;
    v_search_lower text;
BEGIN
    IF auth.uid() IS NULL
       OR app_private.current_role_code() NOT IN ('admin', 'superadmin')
       OR NOT app_private.has_right('view_sale_detail')
       OR NOT app_private.has_right('delete_sale') THEN
        RAISE EXCEPTION 'You do not have access to view administrative Sale data.'
            USING ERRCODE = '42501';
    END IF;
    IF p_include_deleted IS NULL
       OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
       OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 10000 THEN
        RAISE EXCEPTION 'Sales list limit, offset, or status is outside the allowed range.'
            USING ERRCODE = '22023';
    END IF;
    IF p_search IS NOT NULL AND pg_catalog.char_length(p_search) > 100 THEN
        RAISE EXCEPTION 'Sales search must be 100 characters or fewer.'
            USING ERRCODE = '22023';
    END IF;

    v_search := NULLIF(pg_catalog.btrim(p_search), '');
    v_search_lower := pg_catalog.lower(v_search);

    RETURN QUERY
    SELECT s.transno, s.salesdate, s.custno, s.empno,
           totals.transaction_total, s.is_deleted, s.stamp
    FROM public.sales AS s
    LEFT JOIN public.sales_transaction_totals_active AS totals USING (transno)
    WHERE (p_include_deleted OR NOT s.is_deleted)
      AND (
          v_search IS NULL
          OR pg_catalog.strpos(pg_catalog.lower(s.transno), v_search_lower) > 0
          OR pg_catalog.strpos(pg_catalog.lower(COALESCE(s.custno, '')), v_search_lower) > 0
          OR pg_catalog.strpos(pg_catalog.lower(COALESCE(s.empno, '')), v_search_lower) > 0
          OR (
              v_search ~ '^[0-9]{4}$'
              AND v_search <> '0000'
              AND pg_catalog.to_char(s.salesdate, 'YYYY') = v_search
          )
          OR (
              v_search ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
              AND pg_catalog.to_char(s.salesdate, 'YYYY-MM') = v_search
          )
          OR (
              v_search ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
              AND pg_catalog.to_char(s.salesdate, 'YYYY-MM-DD') = v_search
          )
      )
    ORDER BY s.salesdate DESC, s.transno ASC
    LIMIT p_limit
    OFFSET p_offset;
END
$$;

CREATE FUNCTION public.set_sale_deleted(
    p_transno varchar,
    p_is_deleted boolean
)
RETURNS TABLE (transno varchar, is_deleted boolean, stamp varchar)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_transno text;
    v_current_deleted boolean;
BEGIN
    IF auth.uid() IS NULL
       OR app_private.current_role_code() NOT IN ('admin', 'superadmin')
       OR NOT app_private.has_right('delete_sale') THEN
        RAISE EXCEPTION 'You do not have access to change Sale status.'
            USING ERRCODE = '42501';
    END IF;
    IF p_transno IS NULL OR p_is_deleted IS NULL THEN
        RAISE EXCEPTION 'Transaction number and target status are required.'
            USING ERRCODE = '22023';
    END IF;

    v_transno := pg_catalog.upper(pg_catalog.btrim(p_transno));
    IF v_transno !~ '^[A-Z0-9_-]{1,8}$' THEN
        RAISE EXCEPTION 'Transaction number is outside the allowed range.'
            USING ERRCODE = '22023';
    END IF;

    SELECT s.is_deleted
    INTO v_current_deleted
    FROM public.sales AS s
    WHERE s.transno = v_transno
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'The selected Sale does not exist.'
            USING ERRCODE = '23503';
    END IF;
    IF v_current_deleted = p_is_deleted THEN
        RAISE EXCEPTION 'The Sale is already in the requested state.'
            USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.sales AS s
    SET is_deleted = p_is_deleted
    WHERE s.transno = v_transno;

    RETURN QUERY
    SELECT s.transno, s.is_deleted, s.stamp
    FROM public.sales AS s
    WHERE s.transno = v_transno;
END
$$;

REVOKE ALL ON FUNCTION public.sales_admin_list_page(text, integer, integer, boolean)
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.set_sale_deleted(varchar, boolean)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sales_admin_list_page(text, integer, integer, boolean)
    TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_sale_deleted(varchar, boolean)
    TO authenticated;
