BEGIN;

INSERT INTO auth.users (id, email) VALUES
    ('1a111100-0000-4000-8000-000000000001','inventory-manager@example.test'),
    ('1a111100-0000-4000-8000-000000000002','inventory-sales@example.test');
INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status)
SELECT u.id, u.email, 'Inventory', 'Test', r.role_id, 'active'
FROM auth.users AS u JOIN public.app_role AS r
ON r.role_code = CASE u.id
    WHEN '1a111100-0000-4000-8000-000000000001'::uuid THEN 'superadmin'
    ELSE 'user' END
WHERE u.id IN ('1a111100-0000-4000-8000-000000000001','1a111100-0000-4000-8000-000000000002');
INSERT INTO public.user_permission (user_id, right_id)
SELECT '1a111100-0000-4000-8000-000000000002', right_id FROM public.rights_catalog
WHERE right_code IN ('add_sale_detail','edit_sale_detail','delete_sale_detail');

SET LOCAL request.jwt.claims = '{"sub":"1a111100-0000-4000-8000-000000000001","role":"authenticated"}';
INSERT INTO public.customer (custno, custname, payterm) VALUES ('IV001','Inventory Test','COD');
INSERT INTO public.product (prodcode, description, unit) VALUES
    ('IV0001','Tracked One','ea'), ('IV0002','Tracked Two','ea'), ('IV0003','Untracked','ea');
INSERT INTO public.sales (transno, custno, empno, salesdate) VALUES
    ('IVS00001','IV001','D9201','2026-01-02'), ('IVS00002','IV001','D9201','2026-01-02');
INSERT INTO public.salesdetail (transno, prodcode, quantity) VALUES ('IVS00002','IV0001',4);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"1a111100-0000-4000-8000-000000000001","role":"authenticated"}';
SELECT public.record_inventory_movement('IV0001','adjustment',10,2,'Opening count');
SELECT public.record_inventory_movement('IV0002','adjustment',0,1,'Opening count');
SELECT public.record_inventory_movement('IV0002','received',5,1,'Receipt');
DO $$
BEGIN
    BEGIN
        PERFORM public.record_inventory_movement('IV0001','sold',1,2,'Duplicate manual sale');
        RAISE EXCEPTION 'Manual sold movement must be disabled';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;
END;
$$;

SET LOCAL request.jwt.claims = '{"sub":"1a111100-0000-4000-8000-000000000002","role":"authenticated"}';
SELECT public.add_sale_detail('IVS00001','IV0003',NULL);
SELECT public.add_sale_detail('IVS00001','IV0001',3);
SELECT public.edit_sale_detail('IVS00001','IV0001','IV0001',5);
SELECT public.edit_sale_detail('IVS00001','IV0001','IV0001',5);
DO $$
BEGIN
    BEGIN
        PERFORM public.edit_sale_detail('IVS00001','IV0001','IV0002',6);
        RAISE EXCEPTION 'Overselling a replacement product must fail';
    EXCEPTION WHEN SQLSTATE 'P2002' THEN NULL;
    END;
    BEGIN
        PERFORM public.edit_sale_detail('IVS00001','IV0001','IV0001',NULL);
        RAISE EXCEPTION 'Tracked line quantity is required';
    EXCEPTION WHEN SQLSTATE 'P2001' THEN NULL;
    END;
END;
$$;

RESET ROLE;
DO $$
BEGIN
    IF (SELECT sum(quantity) FROM public.inventory_movement WHERE prodcode = 'IV0001') IS DISTINCT FROM 5::numeric
       OR (SELECT sum(quantity) FROM public.inventory_movement WHERE prodcode = 'IV0002') IS DISTINCT FROM 5::numeric
       OR (SELECT count(*) FROM public.inventory_movement WHERE sale_transno = 'IVS00001') <> 2
       OR EXISTS (SELECT 1 FROM public.inventory_movement WHERE prodcode = 'IV0003')
       OR EXISTS (SELECT 1 FROM public.inventory_movement WHERE sale_transno = 'IVS00002') THEN
        RAISE EXCEPTION 'Sale balances, no-op handling, or rollback was incorrect';
    END IF;
END;
$$;

SET LOCAL ROLE authenticated;
SELECT public.edit_sale_detail('IVS00001','IV0001','IV0001',4);
SELECT public.edit_sale_detail('IVS00001','IV0001','IV0002',4);
SELECT public.delete_sale_detail('IVS00001','IV0002');

RESET ROLE;
DO $$
BEGIN
    IF (SELECT sum(quantity) FROM public.inventory_movement WHERE prodcode = 'IV0001') IS DISTINCT FROM 10::numeric
       OR (SELECT sum(quantity) FROM public.inventory_movement WHERE prodcode = 'IV0002') IS DISTINCT FROM 5::numeric
       OR (SELECT count(*) FROM public.inventory_movement WHERE sale_transno = 'IVS00001') <> 6
       OR EXISTS (SELECT 1 FROM public.inventory_movement WHERE sale_transno = 'IVS00001'
          AND actor_id IS DISTINCT FROM '1a111100-0000-4000-8000-000000000002'::uuid) THEN
        RAISE EXCEPTION 'Reducing, replacing, or removing an item did not reconcile stock';
    END IF;
END;
$$;

ROLLBACK;
