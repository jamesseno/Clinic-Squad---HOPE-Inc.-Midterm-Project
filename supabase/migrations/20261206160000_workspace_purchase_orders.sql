CREATE TABLE public.inventory_purchase_order (
    order_id uuid PRIMARY KEY,
    order_no bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
    prodcode varchar(6) NOT NULL REFERENCES public.product,
    supplier text NOT NULL CHECK (length(supplier) BETWEEN 1 AND 120),
    quantity numeric(12,2) NOT NULL CHECK (quantity > 0),
    status text NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered','received','cancelled')),
    ordered_by uuid NOT NULL,
    ordered_at timestamptz NOT NULL DEFAULT now(),
    closed_by uuid,
    closed_at timestamptz,
    CHECK ((status = 'ordered' AND closed_by IS NULL AND closed_at IS NULL)
        OR (status <> 'ordered' AND closed_by IS NOT NULL AND closed_at IS NOT NULL))
);

ALTER TABLE public.inventory_purchase_order ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inventory_purchase_order FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.workspace_purchase_orders(p_search text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF NOT app_private.has_right('edit_product') THEN
        RAISE EXCEPTION 'Product edit access is required.' USING ERRCODE = '42501';
    END IF;
    p_search := lower(trim(coalesce(p_search, '')));
    IF length(p_search) > 100 THEN
        RAISE EXCEPTION 'Search must be 100 characters or fewer.' USING ERRCODE = '22023';
    END IF;
    RETURN (
        SELECT coalesce(jsonb_agg(item ORDER BY (item.status = 'ordered') DESC, item.order_no DESC), '[]')
        FROM (
            SELECT o.order_id, o.order_no, o.prodcode, o.supplier, o.quantity, o.status
            FROM public.inventory_purchase_order AS o
            WHERE strpos(lower(o.prodcode), p_search) > 0 OR strpos(lower(o.supplier), p_search) > 0
                OR strpos('po-' || o.order_no::text, p_search) > 0
            ORDER BY (o.status = 'ordered') DESC, o.order_no DESC
            LIMIT 100
        ) AS item
    );
END;
$$;

CREATE FUNCTION public.create_inventory_purchase_order(
    p_order uuid, p_product text, p_supplier text, p_quantity numeric
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF NOT app_private.has_right('edit_product') THEN
        RAISE EXCEPTION 'Product edit access is required.' USING ERRCODE = '42501';
    END IF;

    p_product := upper(trim(p_product));
    p_supplier := trim(p_supplier);
    IF p_order IS NULL OR p_product IS NULL
       OR length(coalesce(p_supplier, '')) NOT BETWEEN 1 AND 120
       OR p_quantity IS NULL OR p_quantity NOT BETWEEN 0.01 AND 9999999999.99
       OR p_quantity <> round(p_quantity, 2) THEN
        RAISE EXCEPTION 'Enter a product, supplier, and positive quantity.' USING ERRCODE = '22023';
    END IF;
    -- A retry can succeed even if the original order is already closed.
    IF EXISTS (SELECT 1 FROM public.inventory_purchase_order WHERE order_id = p_order
        AND ordered_by = auth.uid() AND prodcode = p_product AND supplier = p_supplier
        AND quantity = p_quantity) THEN
        RETURN;
    END IF;
    PERFORM 1 FROM public.product WHERE prodcode = p_product AND NOT is_deleted FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active product not found.' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.inventory_purchase_order (order_id, prodcode, supplier, quantity, ordered_by)
    VALUES (p_order, p_product, p_supplier, p_quantity, auth.uid())
    ON CONFLICT (order_id) DO NOTHING;

    IF NOT FOUND AND NOT EXISTS (SELECT 1 FROM public.inventory_purchase_order WHERE order_id = p_order
        AND ordered_by = auth.uid() AND prodcode = p_product AND supplier = p_supplier
        AND quantity = p_quantity) THEN
        RAISE EXCEPTION 'This order could not be saved. Start a new order.' USING ERRCODE = '23505';
    END IF;
END;
$$;

CREATE FUNCTION public.close_inventory_purchase_order(p_order uuid, p_status text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_order public.inventory_purchase_order%ROWTYPE;
    v_reorder numeric;
BEGIN
    IF NOT app_private.has_right('edit_product') THEN
        RAISE EXCEPTION 'Product edit access is required.' USING ERRCODE = '42501';
    END IF;
    IF p_status IS NULL OR p_status NOT IN ('received','cancelled') THEN
        RAISE EXCEPTION 'Choose Receive or Cancel.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_order FROM public.inventory_purchase_order WHERE order_id = p_order FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Purchase order not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_order.status = p_status THEN
        RETURN;
    END IF;
    IF v_order.status <> 'ordered' THEN
        RAISE EXCEPTION 'This purchase order is already closed.' USING ERRCODE = 'P0001';
    END IF;

    IF p_status = 'received' THEN
        PERFORM 1 FROM public.product WHERE prodcode = v_order.prodcode AND NOT is_deleted FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'The product must be active before receiving this order.' USING ERRCODE = '22023';
        END IF;
        SELECT reorder_level INTO v_reorder FROM public.inventory_movement
        WHERE prodcode = v_order.prodcode ORDER BY movement_id DESC LIMIT 1;

        PERFORM public.record_inventory_movement(v_order.prodcode, 'received', v_order.quantity,
            coalesce(v_reorder, 0), 'Purchase order PO-' || v_order.order_no);
    END IF;
    UPDATE public.inventory_purchase_order
    SET status = p_status, closed_by = auth.uid(), closed_at = now()
    WHERE order_id = v_order.order_id;
END;
$$;

REVOKE ALL ON FUNCTION public.workspace_purchase_orders(text),
    public.create_inventory_purchase_order(uuid,text,text,numeric),
    public.close_inventory_purchase_order(uuid,text)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.workspace_purchase_orders(text),
    public.create_inventory_purchase_order(uuid,text,text,numeric),
    public.close_inventory_purchase_order(uuid,text)
TO authenticated;
