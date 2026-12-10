BEGIN;

-- The API checks pricing rights before using this view. Resolve product metadata
-- here because the service API role has no direct grant on these product fields.
CREATE VIEW public.management_pricing_rules WITH (security_barrier = true) AS
SELECT rule.id, rule.name, rule.prodcode, rule.minimum_quantity,
    rule.discount_percent, rule.starts_on, rule.ends_on, rule.is_active, product.department_code
FROM public.pricing_rule AS rule
JOIN public.product ON product.prodcode = rule.prodcode
WHERE NOT (product.is_deleted OR product.catalog_archived);
REVOKE ALL ON public.management_pricing_rules FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.management_pricing_rules TO service_role;

-- Retain legacy metadata when the product form omits it.
CREATE OR REPLACE FUNCTION public.workspace_save_catalog_product(p_item jsonb, p_create boolean)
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
            p_item->>'department', coalesce(p_item->>'module', 'product'), p_item->>'unit');
    ELSE
        UPDATE public.product SET product_name = p_item->>'name', description = left(p_item->>'name',30),
            details = p_item->>'description',
            category = CASE WHEN p_item ? 'category' THEN p_item->>'category' ELSE category END,
            department_code = CASE WHEN p_item ? 'department' THEN p_item->>'department' ELSE department_code END,
            module_code = CASE WHEN p_item ? 'module' THEN p_item->>'module' ELSE module_code END,
            unit = p_item->>'unit'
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

COMMIT;
