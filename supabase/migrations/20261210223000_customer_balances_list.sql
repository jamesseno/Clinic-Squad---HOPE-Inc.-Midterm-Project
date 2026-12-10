BEGIN;

CREATE FUNCTION public.list_customer_balances(p_query text DEFAULT '')
RETURNS TABLE (
    custno varchar,
    custname varchar,
    sales_total numeric,
    payments_total numeric,
    balance numeric
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF NOT app_private.has_right('view_payment') THEN
        RAISE EXCEPTION 'You cannot view payment balances.' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT c.custno, c.custname,
        CASE WHEN count(*) FILTER (WHERE b.transno IS NOT NULL AND b.transaction_total IS NULL) = 0
             THEN coalesce(sum(b.transaction_total), 0) END,
        CASE WHEN count(*) FILTER (WHERE b.transno IS NOT NULL AND b.payments_total IS NULL) = 0
             THEN coalesce(sum(b.payments_total), 0) END,
        CASE WHEN count(*) FILTER (WHERE b.transno IS NOT NULL AND b.balance IS NULL) = 0
             THEN coalesce(sum(b.balance), 0) END
    FROM public.customer AS c
    LEFT JOIN public.sales_balance_active AS b ON b.custno = c.custno
    WHERE NOT c.is_deleted AND (
        strpos(lower(c.custno), lower(coalesce(p_query, ''))) > 0 OR
        strpos(lower(coalesce(c.custname, '')), lower(coalesce(p_query, ''))) > 0
    )
    GROUP BY c.custno, c.custname;
END
$$;

REVOKE ALL ON FUNCTION public.list_customer_balances(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_customer_balances(text) TO authenticated;

COMMIT;
