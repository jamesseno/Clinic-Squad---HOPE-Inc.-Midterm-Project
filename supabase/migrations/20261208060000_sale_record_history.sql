BEGIN;

-- Give Managers the Sales actions that are available in the application.
WITH sales_rights (code, name, sort_order) AS (
    VALUES ('add_sale', 'Add Sale', 1), ('edit_sale', 'Edit Sale', 2),
           ('delete_sale', 'Delete Sale', 3), ('view_sale_detail', 'View Sale Detail', 4),
           ('add_sale_detail', 'Add Sale Detail', 5), ('edit_sale_detail', 'Edit Sale Detail', 6),
           ('delete_sale_detail', 'Delete Sale Detail', 7), ('view_payment', 'View Payment', 8),
           ('add_payment', 'Add Payment', 9), ('delete_payment', 'Delete Payment', 11)
)
INSERT INTO public.rights_catalog(module_id, right_code, right_name, display_order, is_active)
SELECT m.module_id, sr.code, sr.name, sr.sort_order, true
FROM public.module AS m CROSS JOIN sales_rights AS sr
WHERE m.module_code = 'sales'
ON CONFLICT (module_id, right_code) DO UPDATE SET is_active = true;

INSERT INTO public.role_permission(role_id, right_id)
SELECT r.role_id, rc.right_id
FROM public.app_role AS r
CROSS JOIN public.rights_catalog AS rc
JOIN public.module AS m USING (module_id)
WHERE r.role_code IN ('admin', 'superadmin') AND m.module_code = 'sales'
  AND rc.right_code IN (
      'add_sale', 'edit_sale', 'delete_sale', 'view_sale_detail', 'add_sale_detail',
      'edit_sale_detail', 'delete_sale_detail', 'view_payment', 'add_payment', 'delete_payment'
  )
ON CONFLICT (role_id, right_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.sale_record_history(p_transno varchar, p_kind text)
RETURNS TABLE (code varchar, description text, value numeric, is_deleted boolean, stamp varchar)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF COALESCE(app_private.current_role_code(), '') NOT IN ('admin', 'superadmin') THEN
        RAISE EXCEPTION 'Manager access is required.' USING ERRCODE = '42501';
    END IF;
    CASE p_kind
        WHEN 'lines' THEN
            IF NOT app_private.has_right('view_sale_detail') THEN
                RAISE EXCEPTION 'Sale Detail access is required.' USING ERRCODE = '42501';
            END IF;
            RETURN QUERY
            SELECT d.prodcode, p.description::text, d.quantity, d.is_deleted, d.stamp
            FROM public.salesdetail AS d
            JOIN public.product AS p USING (prodcode)
            WHERE d.transno = p_transno
            ORDER BY d.is_deleted, d.prodcode;
        WHEN 'payments' THEN
            IF NOT app_private.has_right('view_payment') THEN
                RAISE EXCEPTION 'Payment access is required.' USING ERRCODE = '42501';
            END IF;
            RETURN QUERY
            SELECT p.orno, p.paydate::text, p.amount, p.is_deleted, p.stamp
            FROM public.payment AS p
            WHERE p.transno = p_transno
            ORDER BY p.is_deleted, p.paydate, p.orno;
        ELSE
            RAISE EXCEPTION 'Invalid record type.' USING ERRCODE = '22023';
    END CASE;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_sale_record_deleted(
    p_transno varchar, p_kind text, p_code varchar, p_deleted boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_payment public.payment%ROWTYPE;
    v_balance numeric;
BEGIN
    IF p_kind IS NULL OR p_kind NOT IN ('lines', 'payments') OR p_deleted IS NULL
       OR (p_kind = 'lines' AND p_deleted) THEN
        RAISE EXCEPTION 'Invalid record action.' USING ERRCODE = '22023';
    END IF;
    IF COALESCE(app_private.current_role_code(), '') NOT IN ('admin', 'superadmin')
       OR NOT (CASE WHEN p_kind = 'lines'
           THEN app_private.has_right('view_sale_detail') AND app_private.has_right('delete_sale_detail')
           ELSE app_private.has_right('view_payment') AND app_private.has_right('delete_payment') END) THEN
        RAISE EXCEPTION 'You do not have access to change this record.' USING ERRCODE = '42501';
    END IF;

    -- Match the lock order used by existing Sales mutations and payment entry.
    PERFORM 1 FROM public.sales WHERE transno = p_transno AND NOT is_deleted FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Restore the sale before changing its records.' USING ERRCODE = 'P0002';
    END IF;

    IF p_kind = 'lines' THEN
        PERFORM 1 FROM public.product WHERE prodcode = p_code AND NOT is_deleted FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Restore the product before restoring the line.' USING ERRCODE = '23503';
        END IF;
        UPDATE public.salesdetail SET is_deleted = false
        WHERE transno = p_transno AND prodcode = p_code AND is_deleted;
        IF NOT FOUND AND NOT EXISTS (
            SELECT 1 FROM public.salesdetail WHERE transno = p_transno AND prodcode = p_code
        ) THEN
            RAISE EXCEPTION 'Sale line not found.' USING ERRCODE = 'P0002';
        END IF;
        RETURN;
    END IF;

    SELECT * INTO v_payment FROM public.payment
    WHERE transno = p_transno AND orno = p_code FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Payment receipt not found.' USING ERRCODE = 'P0002';
    END IF;
    IF p_deleted = v_payment.is_deleted THEN
        RETURN;
    END IF;
    IF NOT p_deleted THEN
        SELECT balance INTO v_balance FROM public.sales_balance_active WHERE transno = p_transno;
        IF v_balance IS NULL OR v_payment.amount IS NULL
           OR NOT (v_payment.amount > 0 AND v_payment.amount <= v_balance) THEN
            RAISE EXCEPTION 'This receipt cannot be restored against the current sale balance.'
                USING ERRCODE = 'P2011';
        END IF;
    END IF;
    UPDATE public.payment SET is_deleted = p_deleted WHERE orno = v_payment.orno;
END;
$$;

-- Line edits, removals, and restores must keep active receipts covered.
CREATE OR REPLACE FUNCTION app_private.check_sale_line_payment_total()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_total numeric;
    v_paid numeric;
    v_incomplete boolean;
BEGIN
    SELECT sum(amount), count(amount) <> count(*)
    INTO v_paid, v_incomplete
    FROM public.payment WHERE transno = NEW.transno AND NOT is_deleted;
    IF v_paid IS NULL AND NOT v_incomplete THEN
        RETURN NULL;
    END IF;
    SELECT transaction_total INTO v_total FROM public.sales_transaction_totals_active
    WHERE transno = NEW.transno;
    IF v_incomplete OR v_total IS NULL OR v_total < v_paid THEN
        RAISE EXCEPTION 'This change would leave the sale total below recorded payments or incomplete.'
            USING ERRCODE = 'P2010';
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS salesdetail_zz_check_payment_total ON public.salesdetail;
CREATE TRIGGER salesdetail_zz_check_payment_total
AFTER INSERT OR UPDATE OF prodcode, quantity, is_deleted ON public.salesdetail
FOR EACH ROW EXECUTE FUNCTION app_private.check_sale_line_payment_total();

REVOKE ALL ON FUNCTION app_private.check_sale_line_payment_total()
FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.sale_record_history(varchar, text),
    public.set_sale_record_deleted(varchar, text, varchar, boolean)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sale_record_history(varchar, text),
    public.set_sale_record_deleted(varchar, text, varchar, boolean) TO authenticated;

COMMIT;
