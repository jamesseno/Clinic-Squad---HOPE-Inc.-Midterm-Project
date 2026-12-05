-- Return only active Sales headers and their calculated totals to authorized viewers.
CREATE OR REPLACE FUNCTION public.sales_list_page(
    p_search text,
    p_limit integer,
    p_offset integer
)
RETURNS TABLE (
    transno varchar,
    salesdate date,
    custno varchar,
    empno varchar,
    transaction_total numeric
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
    IF auth.uid() IS NULL OR NOT app_private.has_right('view_sale_detail') THEN
        RAISE EXCEPTION 'You do not have access to view Sales.'
            USING ERRCODE = '42501';
    END IF;
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
       OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 10000 THEN
        RAISE EXCEPTION 'Sales list limit must be 1..100 and offset 0..10000.'
            USING ERRCODE = '22023';
    END IF;
    IF p_search IS NOT NULL AND pg_catalog.char_length(p_search) > 100 THEN
        RAISE EXCEPTION 'Sales search must be 100 characters or fewer.'
            USING ERRCODE = '22023';
    END IF;

    v_search := NULLIF(pg_catalog.btrim(p_search), '');
    v_search_lower := pg_catalog.lower(v_search);

    RETURN QUERY
    SELECT s.transno, s.salesdate, s.custno, s.empno, totals.transaction_total
    FROM public.sales AS s
    JOIN public.sales_transaction_totals_active AS totals USING (transno)
    WHERE NOT s.is_deleted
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

COMMENT ON FUNCTION public.sales_list_page(text, integer, integer) IS
    'Active Sales list for authenticated users with view_sale_detail; returns only header fields and the calculated total.';

REVOKE SELECT ON TABLE public.sales
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.sales_list_page(text, integer, integer)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sales_list_page(text, integer, integer)
    TO authenticated;
