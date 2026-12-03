-- S4-DEV-03 issue #57: write receipts only through the authorized balance check.
REVOKE ALL ON TABLE public.payment FROM PUBLIC, anon, authenticated;

-- The generic Payment triggers use unqualified helpers; replace them for the RPC's empty search path.
CREATE OR REPLACE FUNCTION app_private.trg_payment_set_stamp()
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

REVOKE ALL ON FUNCTION app_private.trg_payment_set_stamp()
    FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS payment_biu_stamp ON public.payment;
CREATE TRIGGER payment_biu_stamp
    BEFORE INSERT OR UPDATE ON public.payment
    FOR EACH ROW EXECUTE FUNCTION app_private.trg_payment_set_stamp();

CREATE OR REPLACE FUNCTION app_private.trg_payment_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
    v_action text;
    v_actor text;
BEGIN
    SELECT pg_catalog.left(
        COALESCE(
            (SELECT u.email FROM public.app_user AS u WHERE u.id = auth.uid()),
            NULLIF(pg_catalog.btrim(pg_catalog.current_setting('app.username', true)), ''),
            session_user::text,
            'unknown'
        ),
        50
    )
    INTO v_actor;

    IF TG_OP = 'INSERT' THEN
        v_action := 'ADD';
        INSERT INTO public.audit_log (table_name, action, record_key, old_values, new_values, action_by)
        VALUES (TG_TABLE_NAME, v_action, NEW.orno, NULL, pg_catalog.to_jsonb(NEW), v_actor);
        RETURN NULL;
    END IF;

    IF (pg_catalog.to_jsonb(OLD) - 'stamp') = (pg_catalog.to_jsonb(NEW) - 'stamp') THEN
        RETURN NULL;
    END IF;

    v_action := CASE
        WHEN NOT OLD.is_deleted AND NEW.is_deleted THEN 'DELETE'
        WHEN OLD.is_deleted AND NOT NEW.is_deleted THEN 'RESTORE'
        ELSE 'EDIT'
    END;
    INSERT INTO public.audit_log (table_name, action, record_key, old_values, new_values, action_by)
    VALUES (TG_TABLE_NAME, v_action, NEW.orno, pg_catalog.to_jsonb(OLD), pg_catalog.to_jsonb(NEW), v_actor);
    RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION app_private.trg_payment_audit()
    FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS payment_aiu_audit ON public.payment;
CREATE TRIGGER payment_aiu_audit
    AFTER INSERT OR UPDATE ON public.payment
    FOR EACH ROW EXECUTE FUNCTION app_private.trg_payment_audit();

CREATE FUNCTION public.create_payment(
    p_orno varchar,
    p_paydate date,
    p_amount numeric,
    p_transno varchar
)
RETURNS TABLE (
    orno varchar,
    paydate date,
    amount numeric,
    transno varchar,
    payments_total numeric,
    balance numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_orno text;
    v_transno text;
    v_transaction_total numeric;
    v_payments_total numeric;
    v_null_amount_count bigint;
    v_balance numeric;
BEGIN
    IF auth.uid() IS NULL OR NOT app_private.has_right('add_payment') THEN
        RAISE EXCEPTION 'You do not have access to record payments.'
            USING ERRCODE = '42501';
    END IF;

    IF p_orno IS NULL OR p_paydate IS NULL OR p_amount IS NULL OR p_transno IS NULL THEN
        RAISE EXCEPTION 'Receipt number, payment date, amount, and sale are required.'
            USING ERRCODE = '22023';
    END IF;

    v_orno := pg_catalog.upper(pg_catalog.btrim(p_orno));
    v_transno := pg_catalog.upper(pg_catalog.btrim(p_transno));
    IF v_orno !~ '^OR[0-9]{6}$'
       OR v_transno !~ '^TR[0-9]{6}$'
       OR p_amount <= 0
       OR p_amount > 99999999.99::numeric
       OR p_amount <> pg_catalog.round(p_amount, 2) THEN
        RAISE EXCEPTION 'Payment values do not meet the data requirements.'
            USING ERRCODE = '22023';
    END IF;

    -- Serialize receipts for one sale so concurrent requests cannot spend the same balance.
    PERFORM 1
    FROM public.sales AS s
    WHERE s.transno = v_transno
      AND NOT s.is_deleted
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'The selected sale is not active.'
            USING ERRCODE = '23503';
    END IF;

    SELECT t.transaction_total
    INTO v_transaction_total
    FROM public.sales_transaction_totals_active AS t
    WHERE t.transno = v_transno;
    IF NOT FOUND OR v_transaction_total IS NULL THEN
        RAISE EXCEPTION 'The sale total is incomplete.'
            USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(pg_catalog.sum(p.amount), 0),
           pg_catalog.count(*) FILTER (WHERE p.amount IS NULL)
    INTO v_payments_total, v_null_amount_count
    FROM public.payment AS p
    WHERE p.transno = v_transno
      AND NOT p.is_deleted;
    IF v_null_amount_count > 0 THEN
        RAISE EXCEPTION 'The current sale balance is incomplete.'
            USING ERRCODE = '22023';
    END IF;

    v_balance := v_transaction_total - v_payments_total;
    IF v_balance <= 0 OR p_amount > v_balance THEN
        RAISE EXCEPTION 'Payment exceeds the current sale balance.'
            USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.payment (orno, paydate, amount, transno)
    VALUES (v_orno, p_paydate, p_amount, v_transno);

    IF app_private.has_right('view_payment') THEN
        orno := v_orno;
        paydate := p_paydate;
        amount := p_amount;
        transno := v_transno;
        payments_total := v_payments_total + p_amount;
        balance := v_balance - p_amount;
    ELSE
        orno := NULL;
        paydate := NULL;
        amount := NULL;
        transno := NULL;
        payments_total := NULL;
        balance := NULL;
    END IF;
    RETURN NEXT;
END
$$;

REVOKE ALL ON FUNCTION public.create_payment(varchar, date, numeric, varchar)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_payment(varchar, date, numeric, varchar)
    TO authenticated;
