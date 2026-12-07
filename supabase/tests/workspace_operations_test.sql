BEGIN;

INSERT INTO auth.users (id, email) VALUES
    ('0ff1ce00-0000-4000-8000-000000000001', 'ops-admin@example.test'),
    ('0ff1ce00-0000-4000-8000-000000000002', 'ops-root@example.test'),
    ('0ff1ce00-0000-4000-8000-000000000003', 'ops-staff@example.test'),
    ('0ff1ce00-0000-4000-8000-000000000004', 'ops-pending@example.test');

INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status)
SELECT u.id, u.email, 'Operations', 'Test', r.role_id, f.status
FROM (VALUES
    ('0ff1ce00-0000-4000-8000-000000000001'::uuid, 'admin', 'active'),
    ('0ff1ce00-0000-4000-8000-000000000002'::uuid, 'superadmin', 'active'),
    ('0ff1ce00-0000-4000-8000-000000000003'::uuid, 'user', 'active'),
    ('0ff1ce00-0000-4000-8000-000000000004'::uuid, 'user', 'pending')
) AS f(id, role, status)
JOIN auth.users AS u USING (id)
JOIN public.app_role AS r ON r.role_code = f.role;

SET LOCAL request.jwt.claims = '{"sub":"0ff1ce00-0000-4000-8000-000000000002","role":"authenticated"}';

INSERT INTO public.customer (custno, custname, payterm) VALUES ('OP001','Operations Test','30D');
INSERT INTO public.product (prodcode, description, unit) VALUES ('OP0001','Operations Test','ea');
INSERT INTO public.pricehist (prodcode, effdate, unitprice) VALUES ('OP0001','2026-01-01',10);
INSERT INTO public.sales (transno, custno, empno, salesdate)
VALUES ('OPS00001','OP001','D9201','2026-01-02'), ('OPS00002','OP001','D9201','2026-01-02');
INSERT INTO public.salesdetail (transno, prodcode, quantity) VALUES ('OPS00001','OP0001',4);
INSERT INTO public.payment (orno, transno, paydate, amount) VALUES ('OPO00001','OPS00001','2026-01-03',10);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"0ff1ce00-0000-4000-8000-000000000003","role":"authenticated"}';
DO $$
DECLARE v jsonb;
BEGIN
    v := public.workspace_operations('2026-01-01','2026-01-31','OPS00001',false);
    IF v ? 'sales' OR v ? 'payments' OR v ? 'customers' OR v ? 'inventory' OR v ? 'accounts' THEN
        RAISE EXCEPTION 'Standard account received data outside its rights';
    END IF;
    BEGIN
        PERFORM public.workspace_low_stock();
        RAISE EXCEPTION 'Unauthorized low-stock read succeeded';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM public.record_inventory_movement('OP0001','received',5,2,'Test');
        RAISE EXCEPTION 'Unauthorized movement succeeded';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$$;

SET LOCAL request.jwt.claims = '{"sub":"0ff1ce00-0000-4000-8000-000000000001","role":"authenticated"}';
SELECT public.record_inventory_movement('OP0001','received',8,2,'Opening count');
SELECT public.record_inventory_movement('OP0001','adjustment',-6,2,'Count correction');
SELECT public.record_inventory_movement('OP0001','returned',1,2,'Restock');
SELECT public.record_inventory_movement('OP0001','adjustment',-1,2,'Count correction');
SELECT public.request_workspace_approval('price','OP0001','New dated price','2026-02-01',12);
DO $$
DECLARE v jsonb;
BEGIN
    v := public.workspace_operations('2026-01-01','2026-01-31','OP0001',false);
    IF v->'inventory'->0->>'on_hand' IS DISTINCT FROM '2.00'
       OR jsonb_array_length(v->'movements') <> 4
       OR (v->>'pendingAccounts')::integer < 1 THEN
        RAISE EXCEPTION 'Inventory or approval notifications are wrong: %', v;
    END IF;
    v := public.workspace_low_stock();
    IF (v->>'count')::integer <> 1
       OR v->'products'->0->>'prodcode' IS DISTINCT FROM 'OP0001' THEN
        RAISE EXCEPTION 'Product at its reorder level was not reported: %', v;
    END IF;
    BEGIN
        PERFORM public.record_inventory_movement('OP0001','adjustment',-3,2,'Negative adjustment');
        RAISE EXCEPTION 'Negative stock succeeded';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;
    v := public.workspace_operations('2026-01-01','2026-01-31','OP0001',false);
    BEGIN
        PERFORM public.review_workspace_approval((v->'approvals'->0->>'request_id')::uuid,true);
        RAISE EXCEPTION 'Self-approval succeeded';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END;
$$;
SELECT public.record_inventory_movement('OP0001','received',1,2,'Restock');
DO $$
BEGIN
    IF (public.workspace_low_stock()->>'count')::integer <> 0 THEN
        RAISE EXCEPTION 'Restocked product should no longer appear in low-stock alerts';
    END IF;
END;
$$;
SELECT public.offboard_employee_account('0ff1ce00-0000-4000-8000-000000000003', (now() AT TIME ZONE 'Asia/Manila')::date, 'D9201');

SET LOCAL request.jwt.claims = '{"sub":"0ff1ce00-0000-4000-8000-000000000002","role":"authenticated"}';
DO $$
DECLARE v jsonb;
BEGIN
    v := public.workspace_operations('2026-01-01','2026-01-31','OPS00001',true);
    IF (v->'totals'->>'sales')::numeric IS DISTINCT FROM 40
       OR (v->'totals'->>'payments')::numeric IS DISTINCT FROM 10
       OR (v->'totals'->>'outstanding')::numeric IS DISTINCT FROM 30
       OR v->'payments'->0->>'orno' IS DISTINCT FROM 'OPO00001'
       OR v->'sales'->0->>'transno' IS DISTINCT FROM 'OPS00001'
       OR v->'offboarded'->0->>'empno' IS DISTINCT FROM 'D9201' THEN
        RAISE EXCEPTION 'Sales, payment export or offboarding snapshot is wrong: %', v;
    END IF;
    IF current_date > date '2026-02-01' AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(v->'overdue') AS sale
        WHERE sale->>'transno' = 'OPS00001'
    ) THEN
        -- Historical seed sales can occupy the ten-item notification window.
        IF jsonb_array_length(v->'overdue') < 10 THEN
            RAISE EXCEPTION 'Expected an overdue notification';
        END IF;
    END IF;
    v := public.workspace_operations('2026-01-01','2026-01-31','OP001',false);
    IF v->'customers'->0->>'custno' IS DISTINCT FROM 'OP001' THEN
        RAISE EXCEPTION 'Customer export filter failed';
    END IF;
    PERFORM public.review_workspace_approval((v->'approvals'->0->>'request_id')::uuid,true);
END;
$$;
SELECT public.request_workspace_approval('void','OPS00002','Duplicate sale',NULL,NULL);

RESET ROLE;
INSERT INTO public.user_permission (user_id, right_id)
SELECT '0ff1ce00-0000-4000-8000-000000000001', right_id FROM public.rights_catalog
WHERE right_code = 'delete_sale';
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"0ff1ce00-0000-4000-8000-000000000001","role":"authenticated"}';
DO $$
DECLARE v jsonb;
BEGIN
    v := public.workspace_operations('2026-01-01','2026-01-31','',false);
    PERFORM public.review_workspace_approval((v->'approvals'->0->>'request_id')::uuid,true);
END;
$$;

RESET ROLE;
DO $$
BEGIN
    IF NOT (SELECT is_blocked FROM public.app_user WHERE id = '0ff1ce00-0000-4000-8000-000000000003')
       OR NOT EXISTS (SELECT 1 FROM public.pricehist WHERE prodcode = 'OP0001' AND effdate = '2026-02-01' AND unitprice = 12)
       OR NOT (SELECT is_deleted FROM public.sales WHERE transno = 'OPS00002') THEN
        RAISE EXCEPTION 'Offboarding or approved changes were not applied';
    END IF;
END;
$$;

ROLLBACK;
