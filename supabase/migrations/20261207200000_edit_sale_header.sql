BEGIN;

INSERT INTO public.rights_catalog (module_id, right_code, right_name, display_order, is_active)
SELECT module_id, 'edit_sale', 'Edit Sale', 2, true
FROM public.module
WHERE module_code = 'sales'
ON CONFLICT (module_id, right_code) DO UPDATE SET is_active = true;

INSERT INTO public.role_permission (role_id, right_id)
SELECT r.role_id, rc.right_id
FROM public.app_role AS r
CROSS JOIN public.rights_catalog AS rc
JOIN public.module AS m USING (module_id)
WHERE r.role_code IN ('admin', 'superadmin')
  AND m.module_code = 'sales'
  AND rc.right_code = 'edit_sale'
ON CONFLICT (role_id, right_id) DO NOTHING;

-- Editors use the same narrow customer and employee lookups as sale creators.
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
    IF auth.uid() IS NULL OR NOT (app_private.has_right('add_sale') OR app_private.has_right('edit_sale')) THEN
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
    IF auth.uid() IS NULL OR NOT (app_private.has_right('add_sale') OR app_private.has_right('edit_sale')) THEN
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

CREATE OR REPLACE FUNCTION public.sale_header_for_edit(p_transno varchar)
RETURNS TABLE (transno varchar, salesdate date, custno varchar, empno varchar)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT app_private.has_right('edit_sale') THEN
        RAISE EXCEPTION 'You do not have access to edit sales.' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT s.transno, s.salesdate, s.custno, s.empno
    FROM public.sales AS s
    WHERE s.transno = p_transno AND NOT s.is_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.sale_header_for_edit(varchar) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sale_header_for_edit(varchar) TO authenticated;

CREATE OR REPLACE FUNCTION public.edit_sale_header(
    p_transno varchar, p_salesdate date, p_custno varchar, p_empno varchar
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_sale public.sales%ROWTYPE;
    v_total numeric;
    v_paid numeric;
    v_unknown_payments bigint;
BEGIN
    IF NOT app_private.has_right('edit_sale') THEN
        RAISE EXCEPTION 'You do not have access to edit sales.' USING ERRCODE = '42501';
    END IF;
    IF p_salesdate IS NULL OR NOT isfinite(p_salesdate)
       OR p_custno IS NULL OR p_custno !~ '^[A-Za-z0-9_-]{1,5}$'
       OR p_empno IS NULL OR p_empno !~ '^[A-Za-z0-9_-]{1,5}$' THEN
        RAISE EXCEPTION 'Enter a valid Sales Date, customer, and employee.' USING ERRCODE = '22023';
    END IF;

    -- Payment creation, line mutations, and voiding lock this same sale.
    SELECT s.* INTO v_sale FROM public.sales AS s
    WHERE s.transno = p_transno AND NOT s.is_deleted
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sale not found or inactive.' USING ERRCODE = 'P0002';
    END IF;
    IF (p_salesdate, p_custno, p_empno) IS NOT DISTINCT FROM
       (v_sale.salesdate, v_sale.custno, v_sale.empno) THEN
        RETURN;
    END IF;

    IF p_custno IS DISTINCT FROM v_sale.custno THEN
        PERFORM 1 FROM public.customer
        WHERE custno = p_custno AND NOT is_deleted FOR NO KEY UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Selected customer is not active.' USING ERRCODE = '23503';
        END IF;
    END IF;
    IF p_empno IS DISTINCT FROM v_sale.empno OR p_salesdate IS DISTINCT FROM v_sale.salesdate THEN
        PERFORM 1 FROM public.employee
        WHERE empno = p_empno AND NOT is_deleted AND hiredate <= p_salesdate
          AND (sepdate IS NULL OR sepdate > p_salesdate)
        FOR NO KEY UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Selected employee is not eligible for this Sales Date.' USING ERRCODE = '23503';
        END IF;
    END IF;

    UPDATE public.sales
    SET salesdate = p_salesdate, custno = p_custno, empno = p_empno
    WHERE transno = v_sale.transno;

    IF p_salesdate IS DISTINCT FROM v_sale.salesdate THEN
        SELECT transaction_total INTO v_total
        FROM public.sales_transaction_totals_active WHERE transno = v_sale.transno;
        IF v_total IS NULL THEN
            RAISE EXCEPTION 'The new Sales Date leaves one or more lines without a quantity or price.'
                USING ERRCODE = '23514', CONSTRAINT = 'sale_edit_incomplete_total';
        END IF;

        SELECT COALESCE(sum(amount), 0), count(*) FILTER (WHERE amount IS NULL)
        INTO v_paid, v_unknown_payments
        FROM public.payment WHERE transno = v_sale.transno AND NOT is_deleted;

        IF v_unknown_payments > 0 OR v_total < v_paid THEN
            RAISE EXCEPTION 'The new total cannot be reconciled with payments already recorded.'
                USING ERRCODE = '23514', CONSTRAINT = 'sale_edit_recorded_payments';
        END IF;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.edit_sale_header(varchar, date, varchar, varchar)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.edit_sale_header(varchar, date, varchar, varchar) TO authenticated;

COMMIT;
