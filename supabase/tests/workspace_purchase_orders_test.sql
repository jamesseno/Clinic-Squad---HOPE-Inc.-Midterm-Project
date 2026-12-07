BEGIN;

INSERT INTO auth.users (id, email) VALUES
    ('abc01900-0000-4000-8000-000000000001','purchase-ops@example.test'),
    ('abc01900-0000-4000-8000-000000000002','purchase-staff@example.test');
INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status)
SELECT u.id, u.email, 'Purchase', 'Test', r.role_id, 'active'
FROM auth.users AS u JOIN public.app_role AS r
ON r.role_code = CASE u.id WHEN 'abc01900-0000-4000-8000-000000000001'::uuid THEN 'admin' ELSE 'user' END
WHERE u.id IN ('abc01900-0000-4000-8000-000000000001','abc01900-0000-4000-8000-000000000002');

SET LOCAL request.jwt.claims = '{"sub":"abc01900-0000-4000-8000-000000000001","role":"authenticated"}';
INSERT INTO public.product (prodcode, description, unit) VALUES ('PO0001','Purchase Test','ea');

SET LOCAL ROLE authenticated;
SELECT public.record_inventory_movement('PO0001','adjustment',2,3,'Opening count');
SELECT public.create_inventory_purchase_order('abc01910-0000-4000-8000-000000000001','PO0001','Test Supply',7);
SELECT public.create_inventory_purchase_order('abc01910-0000-4000-8000-000000000001','PO0001','Test Supply',7);
SELECT public.create_inventory_purchase_order('abc01910-0000-4000-8000-000000000002','PO0001','Other Supplier',5);

DO $$
BEGIN
    IF jsonb_array_length(public.workspace_purchase_orders('test supply')) <> 1
       OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.workspace_low_stock()->'products') AS item
           WHERE item->>'prodcode' = 'PO0001') THEN
        RAISE EXCEPTION 'Order retries must not create duplicate orders or update stock';
    END IF;
END;
$$;

SET LOCAL request.jwt.claims = '{"sub":"abc01900-0000-4000-8000-000000000002","role":"authenticated"}';
DO $$
BEGIN
    BEGIN
        PERFORM public.workspace_purchase_orders('');
        RAISE EXCEPTION 'Unauthorized staff read purchase orders';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM public.close_inventory_purchase_order('abc01910-0000-4000-8000-000000000001','received');
        RAISE EXCEPTION 'Unauthorized staff received stock';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$$;

SET LOCAL request.jwt.claims = '{"sub":"abc01900-0000-4000-8000-000000000001","role":"authenticated"}';
SELECT public.close_inventory_purchase_order('abc01910-0000-4000-8000-000000000001','received');
SELECT public.close_inventory_purchase_order('abc01910-0000-4000-8000-000000000001','received');
SELECT public.close_inventory_purchase_order('abc01910-0000-4000-8000-000000000002','cancelled');

DO $$
BEGIN
    BEGIN
        PERFORM public.close_inventory_purchase_order('abc01910-0000-4000-8000-000000000002','received');
        RAISE EXCEPTION USING ERRCODE = 'P2999', MESSAGE = 'A cancelled order must not receive stock';
    EXCEPTION WHEN SQLSTATE 'P0001' THEN NULL;
    END;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(public.workspace_low_stock()->'products') AS item
          WHERE item->>'prodcode' = 'PO0001') THEN
        RAISE EXCEPTION 'Receiving stock should clear the low-stock alert';
    END IF;
END;
$$;

RESET ROLE;
DO $$
BEGIN
    IF (SELECT sum(quantity) FROM public.inventory_movement WHERE prodcode = 'PO0001') IS DISTINCT FROM 9::numeric
       OR (SELECT count(*) FROM public.inventory_movement WHERE prodcode = 'PO0001' AND kind = 'received') <> 1
       OR (SELECT max(reorder_level) FROM public.inventory_movement WHERE prodcode = 'PO0001') IS DISTINCT FROM 3::numeric
       OR (SELECT status FROM public.inventory_purchase_order WHERE order_id = 'abc01910-0000-4000-8000-000000000001') IS DISTINCT FROM 'received'
       OR (SELECT status FROM public.inventory_purchase_order WHERE order_id = 'abc01910-0000-4000-8000-000000000002') IS DISTINCT FROM 'cancelled' THEN
        RAISE EXCEPTION 'Purchase order receipt did not update stock exactly once';
    END IF;
END;
$$;
ROLLBACK;
