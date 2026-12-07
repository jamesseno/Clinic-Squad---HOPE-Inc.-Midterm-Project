CREATE INDEX IF NOT EXISTS inventory_purchase_receipt_history_idx
ON public.inventory_purchase_receipt (order_id, received_at DESC, receipt_id DESC);

CREATE OR REPLACE FUNCTION public.workspace_purchase_deliveries(p_order uuid, p_offset integer)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS '
BEGIN
    IF NOT app_private.has_right(''edit_product'') THEN
        RAISE EXCEPTION ''Product edit access is required.'' USING ERRCODE = ''42501'';
    END IF;
    IF p_offset IS NULL OR p_offset < 0 THEN
        RAISE EXCEPTION ''Invalid delivery history page.'' USING ERRCODE = ''22023'';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.inventory_purchase_order WHERE order_id = p_order) THEN
        RAISE EXCEPTION ''Purchase order not found.'' USING ERRCODE = ''P0002'';
    END IF;

    RETURN (
        WITH page_rows AS (
            SELECT r.receipt_id, r.quantity, r.received_at,
                coalesce(nullif(trim(concat_ws('' '', u.first_name, u.last_name)), ''''), ''Former account'') AS recorded_by
            FROM public.inventory_purchase_receipt AS r
            LEFT JOIN public.app_user AS u ON u.id = r.received_by
            WHERE r.order_id = p_order
            ORDER BY r.received_at DESC, r.receipt_id DESC
            LIMIT 26 OFFSET p_offset
        )
        SELECT jsonb_build_object(
            ''hasMore'', (SELECT count(*) > 25 FROM page_rows),
            ''deliveries'', (
                SELECT coalesce(jsonb_agg(item ORDER BY item.received_at DESC, item.receipt_id DESC), ''[]''::jsonb)
                FROM (SELECT * FROM page_rows ORDER BY received_at DESC, receipt_id DESC LIMIT 25) AS item
            )
        )
    );
END;
';

REVOKE ALL ON FUNCTION public.workspace_purchase_deliveries(uuid,integer)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.workspace_purchase_deliveries(uuid,integer) TO authenticated;
