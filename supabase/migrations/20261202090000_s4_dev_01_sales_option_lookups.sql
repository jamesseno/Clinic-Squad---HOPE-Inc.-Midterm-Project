-- Narrow, read-only option RPCs for signed-in Sales creators.
CREATE OR REPLACE FUNCTION public.sales_customer_options(
    p_search text DEFAULT NULL,
    p_limit integer DEFAULT 50,
    p_offset integer DEFAULT 0
)
RETURNS TABLE (custno varchar, custname varchar)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_search text;
BEGIN
    IF auth.uid() IS NULL OR NOT app_private.has_right('add_sale') THEN
        RAISE EXCEPTION 'You do not have access to Sales options.'
            USING ERRCODE = '42501';
    END IF;
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
       OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 10000 THEN
        RAISE EXCEPTION 'Option limit must be 1..100 and offset 0..10000.'
            USING ERRCODE = '22023';
    END IF;
    IF p_search IS NOT NULL AND pg_catalog.char_length(p_search) > 100 THEN
        RAISE EXCEPTION 'Option search must be 100 characters or fewer.'
            USING ERRCODE = '22023';
    END IF;

    v_search := NULLIF(pg_catalog.btrim(p_search), '');

    RETURN QUERY
    SELECT c.custno, c.custname
    FROM public.customer AS c
    WHERE NOT c.is_deleted
      AND (
          v_search IS NULL
          OR pg_catalog.strpos(pg_catalog.lower(c.custno), pg_catalog.lower(v_search)) > 0
          OR pg_catalog.strpos(pg_catalog.lower(COALESCE(c.custname, '')), pg_catalog.lower(v_search)) > 0
      )
    ORDER BY c.custno
    LIMIT p_limit
    OFFSET p_offset;
END
$$;

CREATE OR REPLACE FUNCTION public.sales_employee_options(
    p_sales_date date,
    p_search text DEFAULT NULL,
    p_limit integer DEFAULT 50,
    p_offset integer DEFAULT 0
)
RETURNS TABLE (empno varchar, firstname varchar, lastname varchar)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_search text;
BEGIN
    IF auth.uid() IS NULL OR NOT app_private.has_right('add_sale') THEN
        RAISE EXCEPTION 'You do not have access to Sales options.'
            USING ERRCODE = '42501';
    END IF;
    IF p_sales_date IS NULL THEN
        RAISE EXCEPTION 'A Sales Date is required to select eligible employees.'
            USING ERRCODE = '22023';
    END IF;
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
       OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 10000 THEN
        RAISE EXCEPTION 'Option limit must be 1..100 and offset 0..10000.'
            USING ERRCODE = '22023';
    END IF;
    IF p_search IS NOT NULL AND pg_catalog.char_length(p_search) > 100 THEN
        RAISE EXCEPTION 'Option search must be 100 characters or fewer.'
            USING ERRCODE = '22023';
    END IF;

    v_search := NULLIF(pg_catalog.btrim(p_search), '');

    RETURN QUERY
    SELECT e.empno, e.firstname, e.lastname
    FROM public.employee AS e
    WHERE NOT e.is_deleted
      AND e.hiredate IS NOT NULL
      AND e.hiredate <= p_sales_date
      AND (e.sepdate IS NULL OR e.sepdate > p_sales_date)
      AND (
          v_search IS NULL
          OR pg_catalog.strpos(pg_catalog.lower(e.empno), pg_catalog.lower(v_search)) > 0
          OR pg_catalog.strpos(pg_catalog.lower(COALESCE(e.firstname, '')), pg_catalog.lower(v_search)) > 0
          OR pg_catalog.strpos(pg_catalog.lower(COALESCE(e.lastname, '')), pg_catalog.lower(v_search)) > 0
      )
    ORDER BY e.empno
    LIMIT p_limit
    OFFSET p_offset;
END
$$;

REVOKE ALL ON FUNCTION public.sales_customer_options(text, integer, integer)
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.sales_employee_options(date, text, integer, integer)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sales_customer_options(text, integer, integer)
    TO authenticated;
GRANT EXECUTE ON FUNCTION public.sales_employee_options(date, text, integer, integer)
    TO authenticated;
