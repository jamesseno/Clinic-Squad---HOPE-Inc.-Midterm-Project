-- Sales start affecting inventory only after a product has an opening movement.
-- Existing counts and historical sale lines are left as they are.
ALTER TABLE public.inventory_movement
    ADD COLUMN sale_transno varchar(8),
    ALTER COLUMN actor_id DROP NOT NULL,
    DROP CONSTRAINT inventory_movement_quantity_check,
    ADD CONSTRAINT inventory_movement_quantity_check CHECK (quantity <> 0 OR kind = 'adjustment');

CREATE OR REPLACE FUNCTION public.record_inventory_movement(p_product text, p_kind text, p_quantity numeric,
    p_reorder numeric, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_stock numeric;
BEGIN
    IF NOT app_private.has_right('edit_product') THEN
        RAISE EXCEPTION 'Product edit access is required.' USING ERRCODE = '42501';
    END IF;
    IF p_kind IS NULL OR p_kind NOT IN ('received','returned','adjustment')
       OR p_quantity IS NULL OR abs(p_quantity) > 9999999999.99
       OR p_quantity <> round(p_quantity, 2) OR (p_kind <> 'adjustment' AND p_quantity <= 0)
       OR p_reorder IS NULL OR p_reorder NOT BETWEEN 0 AND 9999999999.99 OR p_reorder <> round(p_reorder, 2)
       OR length(coalesce(trim(p_note), '')) NOT BETWEEN 1 AND 250 THEN
        RAISE EXCEPTION 'Enter a valid manual movement, quantity, reorder level and note.' USING ERRCODE = '22023';
    END IF;

    p_product := upper(trim(p_product));
    PERFORM 1 FROM public.product WHERE prodcode = p_product AND NOT is_deleted FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active product not found.' USING ERRCODE = '22023';
    END IF;

    SELECT sum(quantity) INTO v_stock FROM public.inventory_movement WHERE prodcode = p_product;
    IF p_quantity = 0 AND v_stock IS NOT NULL THEN
        RAISE EXCEPTION 'A zero adjustment is only allowed for the opening count.' USING ERRCODE = '22023';
    END IF;
    IF coalesce(v_stock, 0) + p_quantity < 0 THEN
        RAISE EXCEPTION 'That movement would make stock negative.' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.inventory_movement (prodcode, kind, quantity, reorder_level, note, actor_id)
    VALUES (p_product, p_kind, p_quantity, p_reorder, trim(p_note), auth.uid());
END;
$$;

CREATE FUNCTION app_private.post_sale_stock_delta(
    p_prodcode varchar, p_transno varchar, p_delta numeric, p_missing_quantity boolean
)
RETURNS void LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
    v_stock numeric;
    v_reorder numeric;
BEGIN
    IF p_delta = 0 AND NOT p_missing_quantity THEN
        RETURN;
    END IF;

    -- Manual counts also lock the product. An edit RPC may already hold a lock on
    -- the replacement product, so do not wait on the old product during a swap.
    PERFORM 1 FROM public.product WHERE prodcode = p_prodcode FOR UPDATE NOWAIT;
    SELECT reorder_level INTO v_reorder FROM public.inventory_movement
    WHERE prodcode = p_prodcode ORDER BY movement_id DESC LIMIT 1;
    IF NOT FOUND THEN
        RETURN;
    END IF;

    IF p_missing_quantity THEN
        RAISE EXCEPTION 'Enter a quantity for products with inventory tracking.' USING ERRCODE = 'P2001';
    END IF;
    IF p_delta < 0 THEN
        SELECT sum(quantity) INTO v_stock FROM public.inventory_movement WHERE prodcode = p_prodcode;
        IF v_stock + p_delta < 0 THEN
            RAISE EXCEPTION 'There is insufficient stock for this sale quantity.' USING ERRCODE = 'P2002';
        END IF;
    END IF;

    INSERT INTO public.inventory_movement (prodcode, kind, quantity, reorder_level, note, actor_id, sale_transno)
    VALUES (p_prodcode, CASE WHEN p_delta < 0 THEN 'sold' ELSE 'returned' END, p_delta, v_reorder,
        CASE WHEN p_delta < 0 THEN 'Sale quantity added' ELSE 'Sale quantity reversed' END, auth.uid(), p_transno);
END;
$$;

CREATE FUNCTION app_private.sync_sale_detail_stock()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_old_quantity numeric := 0;
    v_new_quantity numeric := 0;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD.prodcode = NEW.prodcode AND OLD.quantity IS NOT DISTINCT FROM NEW.quantity
           AND OLD.is_deleted = NEW.is_deleted THEN
            RETURN NULL;
        END IF;
        IF NOT OLD.is_deleted THEN
            v_old_quantity := coalesce(OLD.quantity, 0);
        END IF;
        IF OLD.prodcode <> NEW.prodcode THEN
            PERFORM app_private.post_sale_stock_delta(OLD.prodcode, OLD.transno, v_old_quantity, false);
            v_old_quantity := 0;
        END IF;
    END IF;
    IF NOT NEW.is_deleted THEN
        v_new_quantity := coalesce(NEW.quantity, 0);
    END IF;
    PERFORM app_private.post_sale_stock_delta(NEW.prodcode, NEW.transno, v_old_quantity - v_new_quantity,
        NOT NEW.is_deleted AND NEW.quantity IS NULL);
    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION app_private.post_sale_stock_delta(varchar,varchar,numeric,boolean),
    app_private.sync_sale_detail_stock() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER salesdetail_aiu_inventory
AFTER INSERT OR UPDATE OF prodcode, quantity, is_deleted ON public.salesdetail
FOR EACH ROW EXECUTE FUNCTION app_private.sync_sale_detail_stock();
