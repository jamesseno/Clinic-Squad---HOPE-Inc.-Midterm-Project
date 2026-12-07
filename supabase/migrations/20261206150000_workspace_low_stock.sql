CREATE FUNCTION public.workspace_low_stock()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_result jsonb;
BEGIN
    -- Match the Inventory read scope in workspace_operations.
    IF NOT (
        app_private.has_right('add_product') OR app_private.has_right('edit_product')
        OR app_private.has_right('delete_product') OR app_private.has_right('add_price')
        OR app_private.has_right('edit_price') OR app_private.has_right('delete_price')
    ) THEN
        RAISE EXCEPTION 'Inventory access is required.' USING ERRCODE = '42501';
    END IF;

    WITH stock AS (
        SELECT prodcode, sum(quantity) AS on_hand
        FROM public.inventory_movement
        GROUP BY prodcode
    ), low AS (
        SELECT p.prodcode, p.description, p.unit, s.on_hand, latest.reorder_level
        FROM stock AS s
        JOIN public.product AS p USING (prodcode)
        JOIN LATERAL (
            SELECT m.reorder_level FROM public.inventory_movement AS m
            WHERE m.prodcode = s.prodcode ORDER BY m.movement_id DESC LIMIT 1
        ) AS latest ON true
        WHERE NOT p.is_deleted AND s.on_hand <= latest.reorder_level
    )
    SELECT jsonb_build_object(
        'count', (SELECT count(*) FROM low),
        'products', (
            SELECT coalesce(jsonb_agg(item ORDER BY item.on_hand, item.prodcode), '[]'::jsonb)
            FROM (SELECT * FROM low ORDER BY on_hand, prodcode LIMIT 100) AS item
        )
    ) INTO v_result;
    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.workspace_low_stock() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.workspace_low_stock() TO authenticated;
