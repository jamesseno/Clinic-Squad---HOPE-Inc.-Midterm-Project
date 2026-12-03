-- S4-DEV-02: the Guide's User Sale Detail view includes sale-date amounts.
DO $$
BEGIN
    IF pg_catalog.to_regprocedure('public.sales_detail_page(character varying)') IS NULL
       OR pg_catalog.to_regclass('public.sales_line_amounts_active') IS NULL
       OR pg_catalog.to_regclass('public.sales_transaction_totals_active') IS NULL THEN
        RAISE EXCEPTION 'Apply the S4 sales calculation contract and detail reader before this migration.'
            USING ERRCODE = '55000';
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.sales_detail_page_with_amounts(p_transno varchar)
RETURNS TABLE (
    transno varchar,
    salesdate date,
    custno varchar,
    custname varchar,
    empno varchar,
    firstname varchar,
    lastname varchar,
    prodcode varchar,
    proddesc varchar,
    quantity numeric,
    unit_price numeric,
    line_amount numeric,
    transaction_total numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_transno varchar;
BEGIN
    IF (SELECT auth.uid()) IS NULL
       OR NOT (SELECT app_private.has_right('view_sale_detail')) THEN
        RAISE EXCEPTION 'You do not have access to view Sale Detail amounts.'
            USING ERRCODE = '42501';
    END IF;
    IF p_transno IS NULL OR pg_catalog.btrim(p_transno) = ''
       OR pg_catalog.char_length(pg_catalog.btrim(p_transno)) > 8 THEN
        RAISE EXCEPTION 'Transaction number is outside the allowed range.'
            USING ERRCODE = '22023';
    END IF;

    v_transno := pg_catalog.upper(pg_catalog.btrim(p_transno));
    RETURN QUERY
    SELECT s.transno, s.salesdate, s.custno, c.custname,
           s.empno, e.firstname, e.lastname,
           detail.prodcode, product.description, detail.quantity,
           amounts.unit_price, amounts.line_amount, totals.transaction_total
    FROM public.sales AS s
    JOIN public.sales_transaction_totals_active AS totals USING (transno)
    LEFT JOIN public.customer AS c ON c.custno = s.custno
    LEFT JOIN public.employee AS e ON e.empno = s.empno
    LEFT JOIN LATERAL (
        SELECT d.prodcode, d.quantity
        FROM public.salesdetail AS d
        WHERE d.transno = s.transno
          AND NOT d.is_deleted
        ORDER BY d.prodcode
    ) AS detail ON true
    LEFT JOIN public.product AS product
      ON product.prodcode = detail.prodcode
     AND NOT product.is_deleted
    LEFT JOIN public.sales_line_amounts_active AS amounts
      ON amounts.transno = s.transno
     AND amounts.prodcode = detail.prodcode
    WHERE s.transno = v_transno
      AND NOT s.is_deleted
    ORDER BY detail.prodcode NULLS LAST;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sale not found or inactive.'
            USING ERRCODE = 'P0002';
    END IF;
END
$$;

REVOKE ALL ON FUNCTION public.sales_detail_page_with_amounts(varchar)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sales_detail_page_with_amounts(varchar)
    TO authenticated;

COMMENT ON FUNCTION public.sales_detail_page_with_amounts(varchar) IS
    'Active Sale Detail with sale-date line and transaction amounts; requires view_sale_detail.';
