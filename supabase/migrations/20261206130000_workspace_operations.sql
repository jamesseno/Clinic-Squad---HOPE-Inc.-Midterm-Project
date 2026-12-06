-- Price approval invokes the existing price stamp trigger under a restricted search path.
CREATE OR REPLACE FUNCTION public.audit_stamp(p_action TEXT) RETURNS TEXT
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
    SELECT left(p_action, 7) || ' ' || left(public.audit_user(), 50) || ' ' ||
           to_char(now() AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD HH12:MI AM');
$$;

CREATE OR REPLACE FUNCTION public.trg_set_stamp() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.stamp := public.audit_stamp('ADD');
    ELSIF (to_jsonb(OLD) - 'stamp') = (to_jsonb(NEW) - 'stamp') THEN
        NEW.stamp := OLD.stamp;                      -- nothing changed
    ELSIF NOT OLD.is_deleted AND NEW.is_deleted THEN
        NEW.stamp := public.audit_stamp('DELETE');
    ELSIF OLD.is_deleted AND NOT NEW.is_deleted THEN
        NEW.stamp := public.audit_stamp('RESTORE');
    ELSE
        NEW.stamp := public.audit_stamp('EDIT');
    END IF;
    RETURN NEW;
END;
$$;

CREATE TABLE public.inventory_movement (
    movement_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    prodcode varchar(6) NOT NULL REFERENCES public.product,
    kind text NOT NULL CHECK (kind IN ('received','sold','returned','adjustment')),
    quantity numeric(12,2) NOT NULL CHECK (quantity <> 0),
    reorder_level numeric(12,2) NOT NULL CHECK (reorder_level >= 0),
    note text NOT NULL CHECK (length(note) BETWEEN 1 AND 250),
    actor_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_movement_product_idx ON public.inventory_movement (prodcode, movement_id DESC);

CREATE TABLE public.workspace_approval (
    request_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind text NOT NULL CHECK (kind IN ('price','void')),
    reference varchar(8) NOT NULL,
    effective_date date,
    price numeric(10,2),
    reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 250),
    requester_id uuid NOT NULL,
    requested_at timestamptz NOT NULL DEFAULT now(),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    reviewer_id uuid,
    reviewed_at timestamptz
);

CREATE TABLE public.employee_offboarding (
    offboarding_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id uuid NOT NULL,
    empno varchar(5) NOT NULL,
    departure_date date NOT NULL,
    actor_id uuid NOT NULL,
    actor_name varchar(50) NOT NULL,
    completed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.inventory_movement ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_approval ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_offboarding ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inventory_movement, public.workspace_approval, public.employee_offboarding
FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.workspace_operations(p_from date, p_to date, p_search text, p_unpaid boolean)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_role text := app_private.current_role_code();
    v_manager boolean := v_role IN ('admin','superadmin');
    v_sales boolean := app_private.has_right('view_sale_detail') AND app_private.has_right('view_payment');
    v_stock boolean := app_private.has_right('add_product') OR app_private.has_right('edit_product')
        OR app_private.has_right('delete_product') OR app_private.has_right('add_price')
        OR app_private.has_right('edit_price') OR app_private.has_right('delete_price');
    v_customers boolean := app_private.has_right('add_customer') OR app_private.has_right('edit_customer')
        OR app_private.has_right('delete_customer');
    v_result jsonb;
    v_data jsonb;
BEGIN
    IF v_role IS NULL THEN
        RAISE EXCEPTION 'An active account is required.' USING ERRCODE = '42501';
    END IF;
    IF p_from IS NULL OR p_to IS NULL OR p_from > p_to OR p_to - p_from > 366
       OR length(coalesce(p_search, '')) > 100 THEN
        RAISE EXCEPTION 'Choose a valid date range of up to one year and a search up to 100 characters.'
            USING ERRCODE = '22023';
    END IF;
    p_search := lower(coalesce(trim(p_search), ''));
    v_result := jsonb_build_object('manager', v_manager, 'canStock', app_private.has_right('edit_product'),
        'canPrice', app_private.has_right('add_price'), 'canVoid', app_private.has_right('view_sale_detail'),
        'canReviewPrice', v_manager AND app_private.has_right('add_price'),
        'canReviewVoid', v_manager AND app_private.has_right('delete_sale'),
        'actor', auth.uid());

    IF v_sales THEN
        WITH report AS (
            SELECT s.transno, s.salesdate, b.custno, b.transaction_total, b.payments_total, b.balance,
                   s.salesdate + CASE c.payterm WHEN '30D' THEN 30 WHEN '45D' THEN 45 WHEN 'COD' THEN 0 END AS due_date
            FROM public.sales_balance_active AS b
            JOIN public.sales AS s USING (transno)
            LEFT JOIN public.customer AS c ON c.custno = b.custno
        ), filtered AS (
            SELECT * FROM report WHERE salesdate BETWEEN p_from AND p_to
                AND (strpos(lower(transno), p_search) > 0 OR strpos(lower(coalesce(custno, '')), p_search) > 0)
        )
        SELECT jsonb_build_object(
            'totals', (SELECT jsonb_build_object(
                'sales', coalesce(sum(transaction_total), 0),
                'payments', (SELECT coalesce(sum(p.amount), 0) FROM public.payment AS p
                    JOIN report AS r USING (transno)
                    WHERE NOT p.is_deleted AND p.paydate BETWEEN p_from AND p_to
                    AND (strpos(lower(r.transno), p_search) > 0 OR strpos(lower(coalesce(r.custno, '')), p_search) > 0)),
                'outstanding', coalesce(sum(balance) FILTER (WHERE balance > 0), 0),
                'incomplete', count(*) FILTER (WHERE balance IS NULL),
                'paymentIncomplete', (SELECT count(*) FROM public.payment AS p
                    JOIN report AS r USING (transno)
                    WHERE NOT p.is_deleted AND p.paydate BETWEEN p_from AND p_to AND p.amount IS NULL
                    AND (strpos(lower(r.transno), p_search) > 0 OR strpos(lower(coalesce(r.custno, '')), p_search) > 0)),
                'count', count(*) FILTER (WHERE NOT coalesce(p_unpaid, false) OR balance > 0)) FROM filtered),
            'sales', (SELECT coalesce(jsonb_agg(x), '[]') FROM
                (SELECT * FROM filtered WHERE NOT coalesce(p_unpaid, false) OR balance > 0
                 ORDER BY salesdate DESC, transno LIMIT 100) AS x),
            'payments', (SELECT coalesce(jsonb_agg(x), '[]') FROM (
                SELECT p.orno, p.transno, p.paydate, p.amount FROM public.payment AS p
                JOIN report AS r USING (transno)
                WHERE NOT p.is_deleted AND p.paydate BETWEEN p_from AND p_to
                    AND (strpos(lower(r.transno), p_search) > 0 OR strpos(lower(coalesce(r.custno, '')), p_search) > 0)
                ORDER BY p.paydate DESC, p.orno LIMIT 100
            ) AS x),
            'overdue', (SELECT coalesce(jsonb_agg(x), '[]') FROM
                (SELECT transno, due_date FROM report WHERE balance > 0 AND due_date < (now() AT TIME ZONE 'Asia/Manila')::date
                    ORDER BY due_date, transno LIMIT 10) AS x)
        ) INTO v_data;
        v_result := v_result || v_data;
    END IF;

    IF v_customers THEN
        SELECT coalesce(jsonb_agg(x), '[]') INTO v_data FROM (
            SELECT custno, custname, payterm FROM public.customer
            WHERE NOT is_deleted AND (strpos(lower(custno), p_search) > 0
                OR strpos(lower(coalesce(custname, '')), p_search) > 0)
            ORDER BY custno LIMIT 100
        ) AS x;
        v_result := v_result || jsonb_build_object('customers', v_data);
    END IF;

    IF v_stock THEN
        SELECT coalesce(jsonb_agg(x), '[]') INTO v_data FROM (
            SELECT p.prodcode, p.description, p.unit, sum(m.quantity) AS on_hand,
                (array_agg(m.reorder_level ORDER BY m.movement_id DESC)
                    FILTER (WHERE m.movement_id IS NOT NULL))[1] AS reorder_level
            FROM public.product AS p LEFT JOIN public.inventory_movement AS m USING (prodcode)
            WHERE NOT p.is_deleted AND (strpos(lower(p.prodcode), p_search) > 0
                OR strpos(lower(coalesce(p.description, '')), p_search) > 0)
            GROUP BY p.prodcode, p.description, p.unit ORDER BY p.prodcode LIMIT 100
        ) AS x;
        v_result := v_result || jsonb_build_object('inventory', v_data,
            'movements', (SELECT coalesce(jsonb_agg(x), '[]') FROM (
                SELECT m.movement_id, m.prodcode, m.kind, m.quantity, m.note, m.created_at
                FROM public.inventory_movement AS m JOIN public.product AS p USING (prodcode)
                WHERE NOT p.is_deleted AND (strpos(lower(p.prodcode), p_search) > 0
                    OR strpos(lower(coalesce(p.description, '')), p_search) > 0)
                ORDER BY m.movement_id DESC LIMIT 20
            ) AS x));
    END IF;

    IF v_manager THEN
        v_result := v_result || jsonb_build_object(
            'pendingAccounts', (SELECT count(*) FROM public.app_user AS u JOIN public.app_role AS r USING (role_id)
                WHERE u.account_status = 'pending' AND NOT u.is_blocked
                    AND (v_role = 'superadmin' OR r.role_code = 'user')),
            'accounts', (SELECT coalesce(jsonb_agg(x), '[]') FROM (
                SELECT u.id, u.empno, u.first_name, u.last_name FROM public.app_user AS u
                JOIN public.app_role AS r USING (role_id)
                WHERE NOT u.is_blocked
                  AND (r.role_code = 'user' OR (r.role_code = 'admin' AND v_role = 'superadmin'))
                  AND (strpos(lower(coalesce(u.empno, '')), p_search) > 0
                      OR strpos(lower(u.first_name || ' ' || u.last_name), p_search) > 0)
                ORDER BY u.empno, u.id LIMIT 100
            ) AS x),
            'offboarded', (SELECT coalesce(jsonb_agg(x), '[]') FROM (
                SELECT empno, departure_date, actor_name, completed_at FROM public.employee_offboarding
                WHERE v_role = 'superadmin' OR actor_id = auth.uid()
                ORDER BY completed_at DESC, offboarding_id LIMIT 20
            ) AS x));
    END IF;
    SELECT coalesce(jsonb_agg(x), '[]') INTO v_data FROM (
        SELECT request_id, kind, reference, effective_date, price, reason, requester_id, status, requested_at
        FROM public.workspace_approval
        WHERE requester_id = auth.uid()
           OR (v_manager AND ((kind = 'price' AND app_private.has_right('add_price'))
                           OR (kind = 'void' AND app_private.has_right('delete_sale'))))
        ORDER BY (status = 'pending') DESC, requested_at DESC, request_id LIMIT 50
    ) AS x;
    RETURN v_result || jsonb_build_object('approvals', v_data);
END;
$$;

CREATE FUNCTION public.record_inventory_movement(p_product text, p_kind text, p_quantity numeric,
    p_reorder numeric, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_stock numeric;
    v_delta numeric;
BEGIN
    IF NOT app_private.has_right('edit_product') THEN
        RAISE EXCEPTION 'Product edit access is required.' USING ERRCODE = '42501';
    END IF;
    IF p_kind IS NULL OR p_kind NOT IN ('received','sold','returned','adjustment')
       OR p_quantity IS NULL OR abs(p_quantity) > 9999999999.99 OR p_quantity = 0
       OR p_quantity <> round(p_quantity, 2) OR (p_kind <> 'adjustment' AND p_quantity < 0)
       OR p_reorder IS NULL OR p_reorder NOT BETWEEN 0 AND 9999999999.99 OR p_reorder <> round(p_reorder, 2)
       OR length(coalesce(trim(p_note), '')) NOT BETWEEN 1 AND 250 THEN
        RAISE EXCEPTION 'Enter a valid movement, quantity, reorder level and note.' USING ERRCODE = '22023';
    END IF;
    PERFORM 1 FROM public.product WHERE prodcode = upper(trim(p_product)) AND NOT is_deleted FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active product not found.' USING ERRCODE = '22023';
    END IF;
    SELECT coalesce(sum(quantity), 0) INTO v_stock FROM public.inventory_movement
    WHERE prodcode = upper(trim(p_product));
    v_delta := CASE p_kind WHEN 'sold' THEN -p_quantity ELSE p_quantity END;
    IF v_stock + v_delta < 0 THEN
        RAISE EXCEPTION 'That movement would make stock negative.' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.inventory_movement (prodcode, kind, quantity, reorder_level, note, actor_id)
    VALUES (upper(trim(p_product)), p_kind, v_delta, p_reorder, trim(p_note), auth.uid());
END;
$$;

CREATE FUNCTION public.request_workspace_approval(p_kind text, p_reference text, p_reason text,
    p_date date, p_price numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    p_reference := upper(trim(p_reference));
    IF length(coalesce(trim(p_reason), '')) NOT BETWEEN 1 AND 250 OR p_reference IS NULL THEN
        RAISE EXCEPTION 'Enter a valid reference and reason.' USING ERRCODE = '22023';
    END IF;
    IF p_kind = 'price' AND app_private.has_right('add_price') THEN
        IF p_date IS NULL OR p_price IS NULL OR p_price NOT BETWEEN 0.01 AND 99999999.99
           OR p_price <> round(p_price, 2)
           OR NOT EXISTS (SELECT 1 FROM public.product WHERE prodcode = p_reference AND NOT is_deleted) THEN
            RAISE EXCEPTION 'Choose an active product, effective date and valid price.' USING ERRCODE = '22023';
        END IF;
    ELSIF p_kind = 'void' AND app_private.has_right('view_sale_detail') THEN
        IF NOT EXISTS (SELECT 1 FROM public.sales WHERE transno = p_reference AND NOT is_deleted) THEN
            RAISE EXCEPTION 'Active sale not found.' USING ERRCODE = '22023';
        END IF;
        p_date := NULL;
        p_price := NULL;
    ELSE
        RAISE EXCEPTION 'You do not have access to request that change.' USING ERRCODE = '42501';
    END IF;
    INSERT INTO public.workspace_approval (kind, reference, effective_date, price, reason, requester_id)
    VALUES (p_kind, p_reference, p_date, p_price, trim(p_reason), auth.uid());
END;
$$;

CREATE FUNCTION public.review_workspace_approval(p_request uuid, p_approve boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_request public.workspace_approval%ROWTYPE;
BEGIN
    IF coalesce(app_private.current_role_code(), '') NOT IN ('admin','superadmin') THEN
        RAISE EXCEPTION 'Manager access is required.' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_request FROM public.workspace_approval WHERE request_id = p_request FOR UPDATE;
    IF NOT FOUND OR v_request.status <> 'pending' OR p_approve IS NULL THEN
        RAISE EXCEPTION 'This request is no longer pending.' USING ERRCODE = '22023';
    END IF;
    IF v_request.requester_id = auth.uid()
       OR NOT app_private.has_right(CASE v_request.kind WHEN 'price' THEN 'add_price' ELSE 'delete_sale' END) THEN
        RAISE EXCEPTION 'A different manager with the relevant right must review this request.'
            USING ERRCODE = '42501';
    END IF;
    IF p_approve THEN
        IF v_request.kind = 'price' THEN
            INSERT INTO public.pricehist (prodcode, effdate, unitprice)
            VALUES (v_request.reference, v_request.effective_date, v_request.price);
        ELSE
            PERFORM public.set_sale_deleted(v_request.reference, true);
        END IF;
    END IF;
    UPDATE public.workspace_approval
    SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
        reviewer_id = auth.uid(), reviewed_at = now()
    WHERE request_id = p_request;
END;
$$;

CREATE FUNCTION public.offboard_employee_account(p_account uuid, p_departure date, p_employee text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_role text;
    v_target_role text;
    v_account public.app_user%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Sign in to continue.' USING ERRCODE = '42501';
    END IF;
    PERFORM 1 FROM public.app_user WHERE id IN (auth.uid(), p_account) ORDER BY id FOR UPDATE;
    v_role := app_private.current_role_code();
    IF coalesce(v_role, '') NOT IN ('admin','superadmin') THEN
        RAISE EXCEPTION 'Manager access is required.' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_account FROM public.app_user WHERE id = p_account;
    SELECT role_code INTO v_target_role FROM public.app_role WHERE role_id = v_account.role_id;
    IF v_target_role IS NULL OR p_account = auth.uid()
       OR (v_target_role <> 'user' AND NOT (v_target_role = 'admin' AND v_role = 'superadmin')) THEN
        RAISE EXCEPTION 'That employee account is outside your scope.' USING ERRCODE = '42501';
    END IF;
    IF p_departure IS NULL OR p_departure > (now() AT TIME ZONE 'Asia/Manila')::date OR v_account.is_blocked THEN
        RAISE EXCEPTION 'Use a departure date of today or earlier and an unblocked account.' USING ERRCODE = '22023';
    END IF;
    IF v_account.empno IS NULL THEN
        SELECT e.empno INTO v_account.empno FROM public.employee AS e
        WHERE e.empno = upper(trim(p_employee)) AND NOT e.is_deleted FOR SHARE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Provide an existing employee number for an unlinked account.' USING ERRCODE = '22023';
        END IF;
    END IF;
    UPDATE public.app_user SET is_blocked = true, empno = v_account.empno WHERE id = p_account;
    INSERT INTO public.employee_offboarding (account_id, empno, departure_date, actor_id, actor_name)
    VALUES (p_account, v_account.empno, p_departure, auth.uid(), public.audit_user());
    INSERT INTO public.audit_log (table_name, action, record_key, new_values, action_by)
    VALUES ('app_user', 'EDIT', p_account::text, jsonb_build_object('is_blocked', true, 'departure_date', p_departure),
        public.audit_user());
END;
$$;

REVOKE ALL ON FUNCTION public.workspace_operations(date,date,text,boolean),
    public.record_inventory_movement(text,text,numeric,numeric,text),
    public.request_workspace_approval(text,text,text,date,numeric),
    public.review_workspace_approval(uuid,boolean), public.offboard_employee_account(uuid,date,text)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.workspace_operations(date,date,text,boolean),
    public.record_inventory_movement(text,text,numeric,numeric,text),
    public.request_workspace_approval(text,text,text,date,numeric),
    public.review_workspace_approval(uuid,boolean), public.offboard_employee_account(uuid,date,text)
TO authenticated;
