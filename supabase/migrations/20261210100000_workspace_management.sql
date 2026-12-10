BEGIN;

INSERT INTO public.module (module_code, module_name, description, display_order)
VALUES
    ('dashboard_access', 'Dashboards', 'Permissions for each dashboard.', 0),
    ('pricing', 'Pricing & Promotions', 'Price lists, discounts and quantity pricing.', 6)
ON CONFLICT (module_code) DO NOTHING;

WITH rights(module_code, right_code, right_name, sort_order) AS (
    VALUES
        ('dashboard_access', 'view_dashboard', 'View Overview dashboard', 1),
        ('dashboard_access', 'edit_dashboard', 'Edit Overview dashboard', 2),
        ('dashboard_access', 'view_inventory_dashboard', 'View Inventory dashboard', 3),
        ('dashboard_access', 'edit_inventory_dashboard', 'Edit Inventory dashboard', 4),
        ('dashboard_access', 'view_sales_dashboard', 'View Sales dashboard', 5),
        ('dashboard_access', 'edit_sales_dashboard', 'Edit Sales dashboard', 6),
        ('product', 'view_product', 'View Products', 0),
        ('pricing', 'view_price', 'View Pricing', 0)
)
INSERT INTO public.rights_catalog (module_id, right_code, right_name, display_order)
SELECT m.module_id, r.right_code, r.right_name, r.sort_order FROM rights r
JOIN public.module m ON m.module_code = r.module_code
ON CONFLICT (module_id, right_code) DO NOTHING;

INSERT INTO public.role_permission (role_id, right_id)
SELECT r.role_id, c.right_id FROM public.app_role r CROSS JOIN public.rights_catalog c
WHERE r.role_code IN ('admin', 'superadmin')
AND c.right_code IN ('view_dashboard','edit_dashboard','view_inventory_dashboard','edit_inventory_dashboard',
    'view_sales_dashboard','edit_sales_dashboard','view_product','view_price')
ON CONFLICT DO NOTHING;

ALTER TABLE public.product
    ADD COLUMN product_name text CHECK (char_length(product_name) BETWEEN 1 AND 100),
    ADD COLUMN details text CHECK (char_length(details) <= 500),
    ADD COLUMN category text CHECK (char_length(category) BETWEEN 1 AND 60),
    ADD COLUMN department_code varchar(3) REFERENCES public.department(deptcode),
    ADD COLUMN module_code text NOT NULL DEFAULT 'product' REFERENCES public.module(module_code),
    ADD COLUMN catalog_archived boolean NOT NULL DEFAULT false;

CREATE TABLE public.catalog_price_terms (
    prodcode varchar(6) PRIMARY KEY REFERENCES public.product(prodcode),
    sale_price numeric(10,2) CHECK (sale_price >= 0),
    tax_rate numeric(5,2) NOT NULL DEFAULT 0 CHECK (tax_rate BETWEEN 0 AND 100)
);
ALTER TABLE public.catalog_price_terms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.catalog_price_terms FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.catalog_price_terms TO service_role;

CREATE INDEX product_department_code_idx ON public.product (department_code, prodcode);

CREATE TABLE public.dashboard_layout (
    dashboard text PRIMARY KEY CHECK (dashboard IN ('overview','inventory','sales')),
    title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
    widgets jsonb NOT NULL CHECK (jsonb_typeof(widgets) = 'array' AND jsonb_array_length(widgets) BETWEEN 1 AND 7),
    revision integer NOT NULL DEFAULT 1
);

INSERT INTO public.dashboard_layout (dashboard, title, widgets) VALUES
    ('overview', 'Dashboard Overview', '["products","stock","revenue","orders"]'),
    ('inventory', 'Inventory Dashboard', '["products","stock","reorder"]'),
    ('sales', 'Sales Dashboard', '["revenue","orders","openOrders"]');

CREATE TABLE public.pricing_rule (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    prodcode varchar(6) NOT NULL REFERENCES public.product(prodcode),
    minimum_quantity integer NOT NULL DEFAULT 1 CHECK (minimum_quantity BETWEEN 1 AND 999999),
    discount_percent numeric(5,2) NOT NULL CHECK (discount_percent BETWEEN 0 AND 100),
    starts_on date NOT NULL,
    ends_on date CHECK (ends_on >= starts_on),
    is_active boolean NOT NULL DEFAULT true
);
CREATE INDEX pricing_rule_product_idx ON public.pricing_rule(prodcode, starts_on, id);

CREATE TABLE public.workspace_module_setting (
    module_key text PRIMARY KEY CHECK (module_key IN ('dashboards','catalog','pricing','orders')),
    enabled boolean NOT NULL DEFAULT true
);
INSERT INTO public.workspace_module_setting(module_key) VALUES ('dashboards'),('catalog'),('pricing'),('orders');

CREATE OR REPLACE FUNCTION app_private.has_right(p_right_code text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.app_user u
        JOIN public.app_role r USING (role_id)
        LEFT JOIN public.rights_catalog c ON c.right_code = p_right_code AND c.is_active
        WHERE u.id = auth.uid() AND u.account_status = 'active' AND NOT u.is_blocked
        AND (r.role_code = 'superadmin' OR NOT EXISTS (
            SELECT 1 FROM public.workspace_module_setting setting WHERE NOT setting.enabled
            AND setting.module_key = CASE
                WHEN p_right_code ~ '_dashboard$' THEN 'dashboards'
                WHEN p_right_code ~ '_product$' THEN 'catalog'
                WHEN p_right_code ~ '_price$' THEN 'pricing'
                WHEN p_right_code ~ '_(sale|sale_detail|payment)$' THEN 'orders'
            END
        ))
        AND (
            (p_right_code = 'view_sale_detail' AND r.role_code IN ('admin','superadmin'))
            OR (c.right_id IS NOT NULL AND r.role_code = 'superadmin')
            OR (r.role_code = 'admin' AND p_right_code IN ('add_product','edit_product','delete_product',
                'add_price','edit_price','delete_price','view_product','view_price',
                'view_dashboard','edit_dashboard','view_inventory_dashboard','edit_inventory_dashboard',
                'view_sales_dashboard','edit_sales_dashboard'))
            OR EXISTS (SELECT 1 FROM public.role_permission rp WHERE rp.role_id = r.role_id AND rp.right_id = c.right_id)
            OR EXISTS (SELECT 1 FROM public.user_permission up WHERE up.user_id = u.id AND up.right_id = c.right_id AND NOT up.is_deleted)
        )
    )
$$;

ALTER TABLE public.dashboard_layout ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pricing_rule ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_module_setting ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dashboard_layout, public.pricing_rule, public.workspace_module_setting FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.dashboard_layout, public.pricing_rule, public.workspace_module_setting TO service_role;

ALTER TABLE public.audit_log ADD COLUMN actor_role text, ADD COLUMN department_code varchar(3);
CREATE FUNCTION app_private.workspace_audit_context()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
BEGIN
    NEW.actor_role := app_private.current_role_code();
    SELECT position.deptcode INTO NEW.department_code FROM public.app_user u
    LEFT JOIN public.employee_current_position position ON position.empno = u.empno
    WHERE u.id = auth.uid();
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION app_private.workspace_audit_context() FROM PUBLIC;
CREATE TRIGGER workspace_audit_context BEFORE INSERT ON public.audit_log
FOR EACH ROW EXECUTE FUNCTION app_private.workspace_audit_context();
GRANT SELECT (actor_role,department_code) ON public.audit_log TO authenticated;

CREATE OR REPLACE VIEW public.audit_log_superadmin
WITH (security_barrier = true, security_invoker = true) AS
SELECT a.audit_id, a.table_name, a.action, a.record_key, snapshots.old_values,
    snapshots.new_values, a.action_by, a.action_at, a.actor_role, a.department_code
FROM public.audit_log a
CROSS JOIN LATERAL app_private.redacted_audit_values(a.audit_id) snapshots
WHERE auth.uid() IS NOT NULL AND app_private.current_role_code() = 'superadmin';

CREATE FUNCTION app_private.log_workspace_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    old_row jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
    new_row jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
    key text;
BEGIN
    key := coalesce(new_row->>TG_ARGV[0], old_row->>TG_ARGV[0]);
    INSERT INTO public.audit_log(table_name, action, record_key, old_values, new_values, action_by)
    VALUES (TG_TABLE_NAME, CASE TG_OP WHEN 'INSERT' THEN 'ADD' WHEN 'DELETE' THEN 'DELETE' ELSE 'EDIT' END,
        key, old_row, new_row, public.audit_user());
    RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION app_private.log_workspace_change() FROM PUBLIC;
CREATE TRIGGER dashboard_layout_audit AFTER INSERT OR UPDATE OR DELETE ON public.dashboard_layout
FOR EACH ROW EXECUTE FUNCTION app_private.log_workspace_change('dashboard');
CREATE TRIGGER pricing_rule_audit AFTER INSERT OR UPDATE OR DELETE ON public.pricing_rule
FOR EACH ROW EXECUTE FUNCTION app_private.log_workspace_change('id');
CREATE TRIGGER workspace_module_setting_audit AFTER UPDATE ON public.workspace_module_setting
FOR EACH ROW EXECUTE FUNCTION app_private.log_workspace_change('module_key');

CREATE TRIGGER catalog_price_terms_audit AFTER INSERT OR UPDATE ON public.catalog_price_terms
FOR EACH ROW EXECUTE FUNCTION app_private.log_workspace_change('prodcode');
CREATE TRIGGER catalog_inventory_audit AFTER INSERT ON public.inventory_movement
FOR EACH ROW EXECUTE FUNCTION app_private.log_workspace_change('prodcode');

CREATE VIEW public.management_catalog WITH (security_barrier=true) AS
SELECT p.prodcode AS sku, coalesce(p.product_name,p.description,p.prodcode) AS name,
    coalesce(p.details,p.description) AS description, p.category, p.unit, p.department_code,
    p.module_code, (p.is_deleted OR p.catalog_archived) AS archived, d.deptname AS department_name,
    price.unitprice AS base_price, terms.sale_price, coalesce(terms.tax_rate,0) AS tax_rate,
    coalesce(stock.quantity,0) AS stock, coalesce(stock.reorder_level,0) AS reorder_level,
    stock.quantity IS NOT NULL AS tracks_stock,
    concat_ws(' ',p.prodcode,p.product_name,p.description,p.details,p.category) AS search_key
FROM public.product p LEFT JOIN public.department d ON d.deptcode=p.department_code
LEFT JOIN public.catalog_price_terms terms ON terms.prodcode=p.prodcode
LEFT JOIN LATERAL (SELECT unitprice FROM public.pricehist
    WHERE prodcode=p.prodcode AND NOT is_deleted AND effdate <= (now() AT TIME ZONE 'Asia/Manila')::date
    ORDER BY effdate DESC LIMIT 1) price ON true
LEFT JOIN LATERAL (SELECT sum(quantity) AS quantity,(array_agg(reorder_level ORDER BY movement_id DESC))[1] AS reorder_level
    FROM public.inventory_movement WHERE prodcode=p.prodcode) stock ON true;

CREATE VIEW public.management_orders WITH (security_barrier=true) AS
SELECT s.transno, s.salesdate, s.custno, c.custname, s.empno, t.transaction_total,
    s.is_deleted AS archived, d.deptcode AS department_code, d.deptname AS department_name,
    concat_ws(' ',s.transno,s.custno,c.custname,s.empno) AS search_key
FROM public.sales s LEFT JOIN public.customer c USING (custno)
LEFT JOIN LATERAL (
    SELECT CASE
        WHEN count(*) FILTER (WHERE sd.quantity IS NULL OR price.unitprice IS NULL) > 0 THEN NULL
        ELSE coalesce(sum(sd.quantity * price.unitprice), 0)
    END AS transaction_total
    FROM public.salesdetail sd
    LEFT JOIN LATERAL (
        SELECT unitprice FROM public.pricehist
        WHERE prodcode=sd.prodcode AND NOT is_deleted AND effdate <= s.salesdate
        ORDER BY effdate DESC LIMIT 1
    ) price ON true
    WHERE sd.transno=s.transno AND NOT sd.is_deleted
) t ON NOT s.is_deleted
LEFT JOIN LATERAL (SELECT deptcode FROM public.jobhistory
    WHERE empno=s.empno AND effdate <= s.salesdate AND NOT is_deleted
    ORDER BY effdate DESC,jobcode LIMIT 1) position ON true
LEFT JOIN public.department d ON d.deptcode=position.deptcode;
REVOKE ALL ON public.management_catalog,public.management_orders FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.management_catalog,public.management_orders TO service_role;

CREATE FUNCTION public.management_dashboard_metrics(p_department text, p_catalog boolean, p_sales boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
    SELECT (CASE WHEN p_catalog THEN (
        SELECT jsonb_build_object('products',count(*),'stock',coalesce(sum(stock),0),
            'reorder',count(*) FILTER (WHERE tracks_stock AND stock <= reorder_level))
        FROM public.management_catalog WHERE NOT archived AND (p_department IS NULL OR department_code=p_department)
    ) ELSE '{}'::jsonb END)
    || (CASE WHEN p_sales THEN (
        SELECT jsonb_build_object('revenue',coalesce(sum(o.transaction_total),0),'orders',count(*),
            'openOrders',count(*) FILTER (WHERE transaction_total IS NOT NULL AND
                transaction_total > coalesce((SELECT sum(p.amount) FROM public.payment p WHERE p.transno=o.transno AND NOT p.is_deleted),0)))
        FROM public.management_orders o WHERE NOT archived
          AND (p_department IS NULL OR department_code=p_department)
          AND salesdate >= date_trunc('month',(now() AT TIME ZONE 'Asia/Manila'))::date
          AND salesdate <= (now() AT TIME ZONE 'Asia/Manila')::date
    ) ELSE '{}'::jsonb END)
$$;
REVOKE ALL ON FUNCTION public.management_dashboard_metrics(text,boolean,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.management_dashboard_metrics(text,boolean,boolean) TO service_role;

CREATE FUNCTION app_private.dashboard_right(p_dashboard text, p_prefix text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
    SELECT CASE p_dashboard
        WHEN 'overview' THEN p_prefix || '_dashboard'
        WHEN 'inventory' THEN p_prefix || '_inventory_dashboard'
        WHEN 'sales' THEN p_prefix || '_sales_dashboard'
    END
$$;

CREATE OR REPLACE FUNCTION app_private.guard_customer_product_action()
RETURNS trigger LANGUAGE plpgsql SET search_path=''
AS $$
DECLARE v_add text; v_edit text; v_delete text;
BEGIN
    CASE TG_TABLE_NAME
        WHEN 'customer' THEN v_add := 'add_customer'; v_edit := 'edit_customer'; v_delete := 'delete_customer';
        WHEN 'product' THEN v_add := 'add_product'; v_edit := 'edit_product'; v_delete := 'delete_product';
        WHEN 'pricehist' THEN v_add := 'add_price'; v_edit := 'edit_price'; v_delete := 'delete_price';
        ELSE RAISE EXCEPTION 'Unsupported business table.' USING ERRCODE = '42501';
    END CASE;
    IF TG_OP = 'INSERT' THEN
        IF (NOT app_private.has_right(v_add) AND NOT (
            TG_TABLE_NAME = 'pricehist' AND app_private.has_right('edit_price')
            AND (to_jsonb(NEW)->>'effdate')::date = (now() AT TIME ZONE 'Asia/Manila')::date
        )) OR ((NEW.is_deleted OR coalesce((to_jsonb(NEW)->>'catalog_archived')::boolean, false))
            AND NOT app_private.has_right(v_delete)) THEN
            RAISE EXCEPTION 'You do not have permission to add this record.' USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;
    IF TG_TABLE_NAME = 'product' AND
        (to_jsonb(NEW)->'catalog_archived') IS DISTINCT FROM (to_jsonb(OLD)->'catalog_archived')
        AND (NOT app_private.has_right(v_delete) OR
            ((to_jsonb(NEW)->>'catalog_archived')::boolean IS FALSE AND
                app_private.current_role_code() <> 'superadmin')) THEN
        RAISE EXCEPTION 'You do not have permission to change this product status.' USING ERRCODE = '42501';
    END IF;
    IF NEW.is_deleted IS DISTINCT FROM OLD.is_deleted AND (
        NOT app_private.has_right(v_delete) OR
        (TG_TABLE_NAME = 'product' AND NOT NEW.is_deleted AND app_private.current_role_code() <> 'superadmin')
    ) THEN
        RAISE EXCEPTION 'You do not have permission to change this record status.' USING ERRCODE = '42501';
    END IF;
    IF (to_jsonb(NEW) - '{is_deleted,stamp,catalog_archived}'::text[]) IS DISTINCT FROM
       (to_jsonb(OLD) - '{is_deleted,stamp,catalog_archived}'::text[])
       AND NOT app_private.has_right(v_edit) THEN
        RAISE EXCEPTION 'You do not have permission to edit this record.' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END
$$;

CREATE FUNCTION app_private.require_management_module(p_module text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
BEGIN
    IF app_private.current_role_code() IS DISTINCT FROM 'superadmin' AND NOT EXISTS (
        SELECT 1 FROM public.workspace_module_setting WHERE module_key = p_module AND enabled
    ) THEN
        RAISE EXCEPTION 'This module is disabled.' USING ERRCODE = '42501';
    END IF;
END
$$;
REVOKE ALL ON FUNCTION app_private.require_management_module(text) FROM PUBLIC;

CREATE FUNCTION public.set_dashboard_layout(p_dashboard text, p_title text, p_widgets text[], p_revision integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE next_revision integer;
BEGIN
    PERFORM app_private.require_management_module('dashboards');
    IF NOT app_private.has_right(app_private.dashboard_right(p_dashboard, 'edit')) THEN
        RAISE EXCEPTION 'Dashboard edit permission is required.' USING ERRCODE = '42501';
    END IF;
    IF coalesce(cardinality(p_widgets),0) NOT BETWEEN 1 AND 7
        OR EXISTS (SELECT 1 FROM unnest(p_widgets) w WHERE w IS NULL OR
            w NOT IN ('products','stock','revenue','orders','openOrders','reorder'))
        OR cardinality(p_widgets) <> (SELECT count(DISTINCT w) FROM unnest(p_widgets) w) THEN
        RAISE EXCEPTION 'Choose valid dashboard widgets without duplicates.' USING ERRCODE = '22023';
    END IF;
    UPDATE public.dashboard_layout SET title = trim(p_title), widgets = to_jsonb(p_widgets), revision = revision + 1
    WHERE dashboard = p_dashboard AND revision = p_revision
    RETURNING revision INTO next_revision;
    IF next_revision IS NULL THEN
        RAISE EXCEPTION 'The dashboard changed. Reload before saving.' USING ERRCODE = '40001';
    END IF;
    RETURN next_revision;
END
$$;

CREATE FUNCTION public.workspace_archive_products(p_codes text[], p_restore boolean DEFAULT false)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE total integer;
BEGIN
    PERFORM app_private.require_management_module('catalog');
    IF NOT app_private.has_right('delete_product') OR (p_restore AND app_private.current_role_code() <> 'superadmin') THEN
        RAISE EXCEPTION 'This product action is restricted.' USING ERRCODE = '42501';
    END IF;
    IF coalesce(cardinality(p_codes),0) NOT BETWEEN 1 AND 50
        OR cardinality(p_codes) <> (SELECT count(DISTINCT code) FROM unnest(p_codes) code) THEN
        RAISE EXCEPTION 'Choose one to fifty different products.' USING ERRCODE = '22023';
    END IF;
    -- Older soft-deleted rows can be restored as well. New catalog archives
    -- preserve the product and price history used to calculate existing orders.
    UPDATE public.product
    SET catalog_archived = NOT p_restore, is_deleted = false
    WHERE prodcode = ANY(p_codes) AND (is_deleted OR catalog_archived) = p_restore;
    GET DIAGNOSTICS total = ROW_COUNT;
    IF total <> cardinality(p_codes) THEN
        RAISE EXCEPTION 'Some products changed status. Reload the list and try again.' USING ERRCODE = '40001';
    END IF;
    RETURN total;
END
$$;

CREATE FUNCTION public.workspace_set_prices(p_codes text[], p_base numeric, p_sale numeric, p_tax numeric)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_code text; v_row public.pricehist%ROWTYPE; v_day date := (now() AT TIME ZONE 'Asia/Manila')::date;
BEGIN
    PERFORM app_private.require_management_module('pricing');
    IF NOT app_private.has_right('edit_price') THEN
        RAISE EXCEPTION 'Price edit permission is required.' USING ERRCODE = '42501';
    END IF;
    IF coalesce(cardinality(p_codes),0) NOT BETWEEN 1 AND 50 OR
        cardinality(p_codes) <> (SELECT count(DISTINCT code) FROM unnest(p_codes) code) OR
        p_base IS NULL OR p_base NOT BETWEEN 0.01 AND 99999999.99 OR
        (p_sale IS NOT NULL AND (p_sale < 0 OR p_sale > p_base)) OR
        p_tax IS NULL OR p_tax NOT BETWEEN 0 AND 100 THEN
        RAISE EXCEPTION 'Enter a valid base price, sale price and tax rate.' USING ERRCODE = '22023';
    END IF;
    FOR v_code IN SELECT code FROM unnest(p_codes) code ORDER BY code LOOP
        PERFORM 1 FROM public.product WHERE prodcode = v_code AND NOT (is_deleted OR catalog_archived) FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'A product was archived or removed. Reload and try again.' USING ERRCODE = '40001';
        END IF;
        SELECT * INTO v_row FROM public.pricehist WHERE prodcode = v_code AND effdate = v_day FOR UPDATE;
        IF FOUND THEN
            IF v_row.is_deleted THEN
                RAISE EXCEPTION 'Today has an archived price. Restore it through the price history first.' USING ERRCODE = '22023';
            END IF;
            UPDATE public.pricehist SET unitprice = p_base WHERE prodcode = v_code AND effdate = v_day;
        ELSE
            INSERT INTO public.pricehist (prodcode, effdate, unitprice) VALUES (v_code, v_day, p_base);
        END IF;
        INSERT INTO public.catalog_price_terms(prodcode,sale_price,tax_rate) VALUES(v_code,p_sale,p_tax)
        ON CONFLICT (prodcode) DO UPDATE SET sale_price=EXCLUDED.sale_price,tax_rate=EXCLUDED.tax_rate;
    END LOOP;
    RETURN cardinality(p_codes);
END
$$;

CREATE FUNCTION public.workspace_save_catalog_product(p_item jsonb, p_create boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
    v_code text := p_item->>'sku';
    v_stock numeric := (p_item->>'stock')::numeric;
    v_previous numeric;
    v_reorder numeric;
BEGIN
    PERFORM app_private.require_management_module('catalog');
    IF NOT app_private.has_right(CASE WHEN p_create THEN 'add_product' ELSE 'edit_product' END) THEN
        RAISE EXCEPTION 'Product permission is required.' USING ERRCODE = '42501';
    END IF;
    IF v_code !~ '^[A-Z0-9_-]{1,6}$' OR length(trim(coalesce(p_item->>'name',''))) NOT BETWEEN 1 AND 100
        OR (v_stock IS NOT NULL AND (v_stock < 0 OR v_stock > 9999999999.99 OR v_stock <> round(v_stock, 2))) THEN
        RAISE EXCEPTION 'Enter valid product details and stock.' USING ERRCODE = '22023';
    END IF;
    IF p_create THEN
        INSERT INTO public.product (prodcode, product_name, description, details, category, department_code, module_code, unit)
        VALUES (v_code, p_item->>'name', left(p_item->>'name',30), p_item->>'description', p_item->>'category',
            p_item->>'department', p_item->>'module', p_item->>'unit');
    ELSE
        UPDATE public.product SET product_name = p_item->>'name', description = left(p_item->>'name',30),
            details = p_item->>'description', category = p_item->>'category', department_code = p_item->>'department',
            module_code = p_item->>'module', unit = p_item->>'unit'
        WHERE prodcode = v_code AND NOT (is_deleted OR catalog_archived);
        IF NOT FOUND THEN RAISE EXCEPTION 'Active product not found.' USING ERRCODE = 'P0002'; END IF;
    END IF;
    IF v_stock IS NOT NULL THEN
        SELECT coalesce(sum(quantity),0), coalesce((array_agg(reorder_level ORDER BY movement_id DESC))[1],0)
        INTO v_previous, v_reorder FROM public.inventory_movement WHERE prodcode = v_code;
        IF v_stock <> v_previous THEN
            INSERT INTO public.inventory_movement(prodcode,kind,quantity,reorder_level,note,actor_id)
            VALUES(v_code,'adjustment',v_stock-v_previous,v_reorder,'Catalog stock update',auth.uid());
        END IF;
    END IF;
    IF p_item->>'basePrice' IS NOT NULL THEN
        PERFORM public.workspace_set_prices(ARRAY[v_code], (p_item->>'basePrice')::numeric,
            (p_item->>'salePrice')::numeric, coalesce((p_item->>'taxRate')::numeric,0));
    END IF;
    IF (p_item->>'archived')::boolean THEN
        PERFORM public.workspace_archive_products(ARRAY[v_code]);
    END IF;
END
$$;

CREATE FUNCTION public.workspace_update_stock(p_sku text, p_stock numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_stock numeric; v_reorder numeric;
BEGIN
    PERFORM app_private.require_management_module('catalog');
    IF NOT app_private.has_right('edit_product') THEN
        RAISE EXCEPTION 'Product edit permission is required.' USING ERRCODE = '42501';
    END IF;
    IF p_stock IS NULL OR p_stock NOT BETWEEN 0 AND 9999999999.99 OR p_stock <> round(p_stock,2) THEN
        RAISE EXCEPTION 'Enter a non-negative stock quantity.' USING ERRCODE = '22023';
    END IF;
    PERFORM 1 FROM public.product WHERE prodcode=p_sku AND NOT (is_deleted OR catalog_archived) FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Active product not found.' USING ERRCODE = 'P0002'; END IF;
    SELECT coalesce(sum(quantity),0), coalesce((array_agg(reorder_level ORDER BY movement_id DESC))[1],0)
    INTO v_stock, v_reorder FROM public.inventory_movement WHERE prodcode=p_sku;
    IF p_stock <> v_stock THEN
        INSERT INTO public.inventory_movement(prodcode,kind,quantity,reorder_level,note,actor_id)
        VALUES (p_sku,'adjustment',p_stock-v_stock,v_reorder,'Dashboard stock update',auth.uid());
    END IF;
END
$$;
REVOKE ALL ON FUNCTION public.workspace_update_stock(text,numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_update_stock(text,numeric) TO authenticated;

CREATE FUNCTION public.workspace_write_pricing_rule(p_id uuid, p_rule jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
BEGIN
    PERFORM app_private.require_management_module('pricing');
    IF NOT app_private.has_right('edit_price') THEN
        RAISE EXCEPTION 'Price edit permission is required.' USING ERRCODE = '42501';
    END IF;
    IF p_rule IS NULL THEN
        DELETE FROM public.pricing_rule WHERE id = p_id;
    ELSIF p_id IS NULL THEN
        INSERT INTO public.pricing_rule (name,prodcode,minimum_quantity,discount_percent,starts_on,ends_on,is_active)
        VALUES (p_rule->>'name',p_rule->>'sku',(p_rule->>'minimumQuantity')::integer,
            (p_rule->>'discountPercent')::numeric,(p_rule->>'startsOn')::date,
            (p_rule->>'endsOn')::date,(p_rule->>'enabled')::boolean);
    ELSE
        UPDATE public.pricing_rule SET name=p_rule->>'name', prodcode=p_rule->>'sku',
            minimum_quantity=(p_rule->>'minimumQuantity')::integer, discount_percent=(p_rule->>'discountPercent')::numeric,
            starts_on=(p_rule->>'startsOn')::date, ends_on=(p_rule->>'endsOn')::date, is_active=(p_rule->>'enabled')::boolean
        WHERE id=p_id;
    END IF;
    IF NOT FOUND THEN RAISE EXCEPTION 'Pricing rule not found.' USING ERRCODE = 'P0002'; END IF;
END
$$;

CREATE FUNCTION public.workspace_save_module_settings(p_settings jsonb, p_defaults text[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_standard integer;
BEGIN
    IF app_private.current_role_code() IS DISTINCT FROM 'superadmin' THEN
        RAISE EXCEPTION 'Superadmin access is required.' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM unnest(p_defaults) r WHERE r IS NULL OR
        r NOT IN ('view_dashboard','view_inventory_dashboard','view_sales_dashboard','view_product','view_price')) THEN
        RAISE EXCEPTION 'Choose valid default viewing rights.' USING ERRCODE = '22023';
    END IF;
    UPDATE public.workspace_module_setting SET enabled = (p_settings->>module_key)::boolean
    WHERE p_settings ? module_key AND enabled IS DISTINCT FROM (p_settings->>module_key)::boolean;
    SELECT role_id INTO STRICT v_standard FROM public.app_role WHERE role_code = 'user';
    DELETE FROM public.role_permission rp USING public.rights_catalog c
    WHERE rp.right_id=c.right_id AND rp.role_id=v_standard
      AND c.right_code IN ('view_dashboard','view_inventory_dashboard','view_sales_dashboard','view_product','view_price')
      AND NOT (c.right_code = ANY(p_defaults));
    INSERT INTO public.role_permission(role_id,right_id)
    SELECT v_standard,right_id FROM public.rights_catalog WHERE is_active AND right_code=ANY(p_defaults)
    ON CONFLICT DO NOTHING;
END
$$;

REVOKE ALL ON FUNCTION public.workspace_save_catalog_product(jsonb,boolean),
 public.workspace_write_pricing_rule(uuid,jsonb), public.workspace_save_module_settings(jsonb,text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_save_catalog_product(jsonb,boolean),
 public.workspace_write_pricing_rule(uuid,jsonb), public.workspace_save_module_settings(jsonb,text[]) TO authenticated;

REVOKE ALL ON FUNCTION public.set_dashboard_layout(text,text,text[],integer),
 public.workspace_archive_products(text[],boolean), public.workspace_set_prices(text[],numeric,numeric,numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_dashboard_layout(text,text,text[],integer),
 public.workspace_archive_products(text[],boolean), public.workspace_set_prices(text[],numeric,numeric,numeric) TO authenticated;

COMMIT;
