BEGIN;

INSERT INTO auth.users (id, email) VALUES
    ('abc02900-0000-4000-8000-000000000001','partial-purchase@example.test'),
    ('abc02900-0000-4000-8000-000000000002','partial-staff@example.test');
INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status)
SELECT u.id, u.email, 'Partial', 'Test', r.role_id, 'active'
FROM auth.users AS u JOIN public.app_role AS r
ON r.role_code = CASE u.id WHEN 'abc02900-0000-4000-8000-000000000001'::uuid THEN 'admin' ELSE 'user' END
WHERE u.id IN ('abc02900-0000-4000-8000-000000000001','abc02900-0000-4000-8000-000000000002');

SET LOCAL request.jwt.claims = '{"sub":"abc02900-0000-4000-8000-000000000001","role":"authenticated"}';
INSERT INTO public.product (prodcode, description, unit) VALUES ('PP0001','Partial Receipt Test','ea');

SET LOCAL ROLE authenticated;
SELECT public.record_inventory_movement('PP0001','adjustment',2,3,'Opening count');
SELECT public.create_inventory_purchase_order('abc02910-0000-4000-8000-000000000001','PP0001','Partial Supply',20);
SELECT public.create_inventory_purchase_order('abc02910-0000-4000-8000-000000000002','PP0001','Other Supplier',10);

SET LOCAL request.jwt.claims = '{"sub":"abc02900-0000-4000-8000-000000000002","role":"authenticated"}';
DO $$
BEGIN
    BEGIN
        PERFORM public.workspace_purchase_deliveries('abc02910-0000-4000-8000-000000000001', 0);
        RAISE EXCEPTION 'User without product edit right read delivery history';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM public.receive_inventory_purchase_order('abc02910-0000-4000-8000-000000000001',
            'abc02920-0000-4000-8000-000000000001',12);
        RAISE EXCEPTION 'User without product edit right received stock';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$$;

SET LOCAL request.jwt.claims = '{"sub":"abc02900-0000-4000-8000-000000000001","role":"authenticated"}';
SELECT public.receive_inventory_purchase_order('abc02910-0000-4000-8000-000000000001',
    'abc02920-0000-4000-8000-000000000001',12);
SELECT public.receive_inventory_purchase_order('abc02910-0000-4000-8000-000000000001',
    'abc02920-0000-4000-8000-000000000001',12);

DO $$
DECLARE
    v_order jsonb := public.workspace_purchase_orders('partial supply')->0;
BEGIN
    IF v_order->>'status' IS DISTINCT FROM 'ordered'
       OR (v_order->>'received_quantity')::numeric IS DISTINCT FROM 12::numeric THEN
        RAISE EXCEPTION 'Expected an open order with 12 units received';
    END IF;
    BEGIN
        PERFORM public.receive_inventory_purchase_order('abc02910-0000-4000-8000-000000000001',
            'abc02920-0000-4000-8000-000000000002',9);
        RAISE EXCEPTION 'Receipt above the outstanding balance succeeded';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;
    BEGIN
        PERFORM public.receive_inventory_purchase_order('abc02910-0000-4000-8000-000000000001',
            'abc02920-0000-4000-8000-000000000001',7);
        RAISE EXCEPTION 'Changing the quantity on a recorded delivery succeeded';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
END;
$$;

SELECT public.receive_inventory_purchase_order('abc02910-0000-4000-8000-000000000001',
    'abc02920-0000-4000-8000-000000000002',8);
SELECT public.receive_inventory_purchase_order('abc02910-0000-4000-8000-000000000001',
    'abc02920-0000-4000-8000-000000000002',8);
SELECT public.receive_inventory_purchase_order('abc02910-0000-4000-8000-000000000002',
    'abc02920-0000-4000-8000-000000000003',4);
SELECT public.close_inventory_purchase_order('abc02910-0000-4000-8000-000000000002','cancelled');
SELECT public.receive_inventory_purchase_order('abc02910-0000-4000-8000-000000000002',
    'abc02920-0000-4000-8000-000000000003',4);

DO $$
DECLARE
    v_history jsonb := public.workspace_purchase_deliveries('abc02910-0000-4000-8000-000000000001', 0);
    v_page jsonb := public.workspace_purchase_deliveries('abc02910-0000-4000-8000-000000000001', 1);
BEGIN
    IF jsonb_array_length(v_history->'deliveries') <> 2
       OR (v_history->'deliveries'->0->>'quantity')::numeric IS DISTINCT FROM 8::numeric
       OR (v_page->'deliveries'->0->>'quantity')::numeric IS DISTINCT FROM 12::numeric
       OR v_page->'deliveries'->0->>'recorded_by' IS DISTINCT FROM 'Partial Test'
       OR v_page->'deliveries'->0->>'received_at' IS NULL THEN
        RAISE EXCEPTION 'Delivery history omitted or misordered receipt data: %', v_history;
    END IF;
END;
$$;

RESET ROLE;
DO $$
BEGIN
    IF (SELECT sum(quantity) FROM public.inventory_movement WHERE prodcode = 'PP0001') IS DISTINCT FROM 26::numeric
       OR (SELECT count(*) FROM public.inventory_movement WHERE prodcode = 'PP0001' AND kind = 'received') <> 3
       OR NOT EXISTS (SELECT 1 FROM public.inventory_purchase_order WHERE order_id = 'abc02910-0000-4000-8000-000000000001'
          AND status = 'received' AND received_quantity = 20 AND closed_at IS NOT NULL)
       OR NOT EXISTS (SELECT 1 FROM public.inventory_purchase_order WHERE order_id = 'abc02910-0000-4000-8000-000000000002'
          AND status = 'cancelled' AND received_quantity = 4) THEN
        RAISE EXCEPTION 'Partial receiving, final receipt, or cancellation posted incorrect stock';
    END IF;
END;
$$;
ROLLBACK;
