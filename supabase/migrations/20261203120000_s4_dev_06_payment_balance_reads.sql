-- S4-DEV-06 issue #61: expose payment balances through the Payment view right.
CREATE FUNCTION public.payment_balance_for_sale(p_transno varchar)
RETURNS TABLE (
    transno varchar,
    payments_total numeric,
    balance numeric,
    payments jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_transno text;
    v_transaction_total numeric;
    v_payments_total numeric;
    v_balance numeric;
    v_payments jsonb;
BEGIN
    IF auth.uid() IS NULL OR NOT app_private.has_right('view_payment') THEN
        RAISE EXCEPTION 'You do not have access to view payment balances.'
            USING ERRCODE = '42501';
    END IF;
    IF p_transno IS NULL THEN
        RAISE EXCEPTION 'A transaction number is required.'
            USING ERRCODE = '22023';
    END IF;

    v_transno := pg_catalog.upper(pg_catalog.btrim(p_transno));
    IF v_transno !~ '^TR[0-9]{6}$' THEN
        RAISE EXCEPTION 'Enter a valid transaction number.'
            USING ERRCODE = '22023';
    END IF;

    SELECT b.transaction_total,
           b.payments_total,
           b.balance,
           COALESCE((
               SELECT pg_catalog.jsonb_agg(
                   pg_catalog.jsonb_build_object(
                       'orno', p.orno,
                       'paydate', p.paydate,
                       'amount', p.amount
                   ) ORDER BY p.paydate, p.orno
               )
               FROM public.payment AS p
               WHERE p.transno = b.transno
                 AND NOT p.is_deleted
           ), '[]'::jsonb)
    INTO v_transaction_total, v_payments_total, v_balance, v_payments
    FROM public.sales_balance_active AS b
    WHERE b.transno = v_transno;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'The selected sale is not active.'
            USING ERRCODE = '23503';
    END IF;

    transno := v_transno;
    payments_total := CASE
        WHEN v_transaction_total IS NULL THEN NULL::numeric
        ELSE v_payments_total
    END;
    balance := v_balance;
    payments := v_payments;
    RETURN NEXT;
END
$$;

CREATE FUNCTION public.payment_balance_for_customer(p_custno varchar)
RETURNS TABLE (custno varchar, customer_balance numeric)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_custno text;
    v_customer_balance numeric;
BEGIN
    IF auth.uid() IS NULL OR NOT app_private.has_right('view_payment') THEN
        RAISE EXCEPTION 'You do not have access to view payment balances.'
            USING ERRCODE = '42501';
    END IF;
    IF p_custno IS NULL THEN
        RAISE EXCEPTION 'A customer number is required.'
            USING ERRCODE = '22023';
    END IF;

    v_custno := pg_catalog.upper(pg_catalog.btrim(p_custno));
    IF v_custno !~ '^[A-Z0-9_-]{1,5}$' THEN
        RAISE EXCEPTION 'Enter a valid customer number.'
            USING ERRCODE = '22023';
    END IF;

    SELECT b.customer_balance
    INTO v_customer_balance
    FROM public.customer_balance_active AS b
    WHERE b.custno = v_custno;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'The selected customer is not active.'
            USING ERRCODE = '23503';
    END IF;

    custno := v_custno;
    customer_balance := v_customer_balance;
    RETURN NEXT;
END
$$;

REVOKE ALL ON FUNCTION public.payment_balance_for_sale(varchar)
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.payment_balance_for_customer(varchar)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.payment_balance_for_sale(varchar)
    TO authenticated;
GRANT EXECUTE ON FUNCTION public.payment_balance_for_customer(varchar)
    TO authenticated;
