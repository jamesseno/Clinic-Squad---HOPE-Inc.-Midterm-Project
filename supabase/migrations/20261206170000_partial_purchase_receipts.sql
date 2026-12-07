ALTER TABLE public.inventory_purchase_order
    ADD COLUMN received_quantity numeric(12,2) NOT NULL DEFAULT 0;

-- Older received orders already posted their full quantity to inventory.
UPDATE public.inventory_purchase_order
SET received_quantity = quantity
WHERE status = 'received';

ALTER TABLE public.inventory_purchase_order ADD CONSTRAINT inventory_purchase_order_received_quantity_check
CHECK (
    received_quantity BETWEEN 0 AND quantity
    AND ((status = 'received' AND received_quantity = quantity)
        OR (status <> 'received' AND received_quantity < quantity))
);

CREATE TABLE public.inventory_purchase_receipt (
    order_id uuid NOT NULL REFERENCES public.inventory_purchase_order (order_id),
    receipt_id uuid NOT NULL,
    quantity numeric(12,2) NOT NULL CHECK (quantity > 0),
    received_by uuid NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (order_id, receipt_id)
);
ALTER TABLE public.inventory_purchase_receipt ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inventory_purchase_receipt FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.workspace_purchase_orders(p_search text)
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
            SELECT o.order_id, o.order_no, o.prodcode, o.supplier, o.quantity, o.received_quantity, o.status
            FROM public.inventory_purchase_order AS o
            WHERE strpos(lower(o.prodcode), p_search) > 0 OR strpos(lower(o.supplier), p_search) > 0
                OR strpos('po-' || o.order_no::text, p_search) > 0
            ORDER BY (o.status = 'ordered') DESC, o.order_no DESC
            LIMIT 100
        ) AS item
    );
END;
$$;

CREATE FUNCTION app_private.post_purchase_receipt(p_order uuid, p_receipt uuid, p_quantity numeric)
RETURNS void
LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
    v_order public.inventory_purchase_order%ROWTYPE;
    v_receipt public.inventory_purchase_receipt%ROWTYPE;
    v_remaining numeric;
    v_reorder numeric;
BEGIN
    -- Serialize receipt and cancellation on the same order row.
    SELECT * INTO v_order FROM public.inventory_purchase_order WHERE order_id = p_order FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Purchase order not found.' USING ERRCODE = 'P0002';
    END IF;

    SELECT * INTO v_receipt FROM public.inventory_purchase_receipt
    WHERE order_id = p_order AND receipt_id = p_receipt;
    IF FOUND THEN
        IF v_receipt.quantity = p_quantity AND v_receipt.received_by = auth.uid() THEN
            RETURN;
        END IF;
        RAISE EXCEPTION 'This delivery was already recorded with different details.' USING ERRCODE = '23505';
    END IF;
    -- Older callers still receive the entire outstanding balance.
    IF p_receipt IS NULL AND v_order.status = 'received' THEN
        RETURN;
    END IF;
    IF v_order.status <> 'ordered' THEN
        RAISE EXCEPTION 'This purchase order is already closed.' USING ERRCODE = 'P0001';
    END IF;

    v_remaining := v_order.quantity - v_order.received_quantity;
    p_quantity := coalesce(p_quantity, v_remaining);
    IF p_quantity NOT BETWEEN 0.01 AND v_remaining OR p_quantity <> round(p_quantity, 2) THEN
        RAISE EXCEPTION 'Enter a positive quantity no greater than the remaining units.' USING ERRCODE = '22023';
    END IF;

    PERFORM 1 FROM public.product WHERE prodcode = v_order.prodcode AND NOT is_deleted FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'The product must be active before receiving this order.' USING ERRCODE = '22023';
    END IF;
    SELECT reorder_level INTO v_reorder FROM public.inventory_movement
    WHERE prodcode = v_order.prodcode ORDER BY movement_id DESC LIMIT 1;
    PERFORM public.record_inventory_movement(v_order.prodcode, 'received', p_quantity,
        coalesce(v_reorder, 0), 'Purchase order PO-' || v_order.order_no);

    INSERT INTO public.inventory_purchase_receipt (order_id, receipt_id, quantity, received_by)
    VALUES (p_order, coalesce(p_receipt, gen_random_uuid()), p_quantity, auth.uid());

    UPDATE public.inventory_purchase_order
    SET received_quantity = v_order.received_quantity + p_quantity,
        status = CASE WHEN p_quantity = v_remaining THEN 'received' ELSE 'ordered' END,
        closed_by = CASE WHEN p_quantity = v_remaining THEN auth.uid() END,
        closed_at = CASE WHEN p_quantity = v_remaining THEN now() END
    WHERE order_id = p_order;
END;
$$;

CREATE FUNCTION public.receive_inventory_purchase_order(p_order uuid, p_receipt uuid, p_quantity numeric)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF NOT app_private.has_right('edit_product') THEN
        RAISE EXCEPTION 'Product edit access is required.' USING ERRCODE = '42501';
    END IF;
    IF p_receipt IS NULL OR p_quantity IS NULL THEN
        RAISE EXCEPTION 'A delivery ID and quantity are required.' USING ERRCODE = '22023';
    END IF;
    PERFORM app_private.post_purchase_receipt(p_order, p_receipt, p_quantity);
END;
$$;

CREATE OR REPLACE FUNCTION public.close_inventory_purchase_order(p_order uuid, p_status text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_status text;
BEGIN
    IF NOT app_private.has_right('edit_product') THEN
        RAISE EXCEPTION 'Product edit access is required.' USING ERRCODE = '42501';
    END IF;
    IF p_status = 'received' THEN
        PERFORM app_private.post_purchase_receipt(p_order, NULL, NULL);
        RETURN;
    END IF;
    IF p_status IS DISTINCT FROM 'cancelled' THEN
        RAISE EXCEPTION 'Choose Receive or Cancel.' USING ERRCODE = '22023';
    END IF;

    SELECT status INTO v_status FROM public.inventory_purchase_order WHERE order_id = p_order FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Purchase order not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_status = 'cancelled' THEN
        RETURN;
    END IF;
    IF v_status <> 'ordered' THEN
        RAISE EXCEPTION 'This purchase order is already closed.' USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.inventory_purchase_order
    SET status = 'cancelled', closed_by = auth.uid(), closed_at = now()
    WHERE order_id = p_order;
END;
$$;

REVOKE ALL ON FUNCTION app_private.post_purchase_receipt(uuid,uuid,numeric),
    public.receive_inventory_purchase_order(uuid,uuid,numeric)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.receive_inventory_purchase_order(uuid,uuid,numeric) TO authenticated;
