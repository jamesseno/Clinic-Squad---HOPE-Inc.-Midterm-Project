BEGIN;

CREATE OR REPLACE FUNCTION public.workspace_dashboard_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role text := app_private.current_role_code();
    v_today date := (now() AT TIME ZONE 'Asia/Manila')::date;
    v_start date := date_trunc('month', v_today::timestamp)::date;
    v_result jsonb := '{}'::jsonb;
    v_sales jsonb;
BEGIN
    IF v_role IS NULL THEN
        RAISE EXCEPTION 'An active workspace account is required.' USING ERRCODE = '42501';
    END IF;

    IF app_private.has_right('add_customer') OR app_private.has_right('edit_customer')
       OR app_private.has_right('delete_customer') THEN
        v_result := v_result || jsonb_build_object('activeCustomers', (
            SELECT count(*) FROM public.customer WHERE NOT is_deleted
        ));
    END IF;

    IF v_role IN ('admin', 'superadmin') OR app_private.has_right('add_product')
       OR app_private.has_right('edit_product') OR app_private.has_right('delete_product')
       OR app_private.has_right('add_price') OR app_private.has_right('edit_price')
       OR app_private.has_right('delete_price') THEN
        v_result := v_result || jsonb_build_object('activeProducts', (
            SELECT count(*) FROM public.product WHERE NOT is_deleted
        ));
    END IF;

    IF app_private.has_right('edit_product') THEN
        v_result := v_result || jsonb_build_object('openPurchaseOrders', (
            SELECT count(*) FROM public.inventory_purchase_order WHERE status = 'ordered'
        ));
    END IF;

    IF app_private.has_right('view_sale_detail') THEN
        SELECT jsonb_build_object(
            'amount', COALESCE(sum(t.transaction_total), 0),
            'incomplete', count(*) FILTER (WHERE t.transaction_total IS NULL),
            'from', v_start,
            'to', v_today
        )
        INTO v_sales
        FROM public.sales AS s
        LEFT JOIN public.sales_transaction_totals_active AS t USING (transno)
        WHERE NOT s.is_deleted AND s.salesdate BETWEEN v_start AND v_today;

        v_result := v_result || jsonb_build_object('salesRevenue', v_sales);
    END IF;

    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.workspace_dashboard_summary() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.workspace_dashboard_summary() TO authenticated;

COMMIT;
