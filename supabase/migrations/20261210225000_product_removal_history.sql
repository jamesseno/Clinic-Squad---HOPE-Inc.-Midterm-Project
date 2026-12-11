BEGIN;

-- The existing inactive flag keeps both kinds of removal out of active queries.
-- Previous removals retain their current placement in the Deleted list.
ALTER TABLE public.product ADD COLUMN catalog_archive_only boolean NOT NULL DEFAULT false
    CHECK (NOT catalog_archive_only OR (catalog_archived AND NOT is_deleted));

CREATE OR REPLACE VIEW public.management_catalog WITH (security_barrier=true) AS
SELECT p.prodcode AS sku, coalesce(p.product_name,p.description,p.prodcode) AS name,
    coalesce(p.details,p.description) AS description, p.category, p.unit, p.department_code,
    p.module_code, (p.is_deleted OR p.catalog_archived) AS archived, d.deptname AS department_name,
    price.unitprice AS base_price, terms.sale_price, coalesce(terms.tax_rate,0) AS tax_rate,
    coalesce(stock.quantity,0) AS stock, coalesce(stock.reorder_level,0) AS reorder_level,
    stock.quantity IS NOT NULL AS tracks_stock,
    concat_ws(' ',p.prodcode,p.product_name,p.description,p.details,p.category) AS search_key,
    p.catalog_archive_only
FROM public.product p LEFT JOIN public.department d ON d.deptcode=p.department_code
LEFT JOIN public.catalog_price_terms terms ON terms.prodcode=p.prodcode
LEFT JOIN LATERAL (SELECT unitprice FROM public.pricehist
    WHERE prodcode=p.prodcode AND NOT is_deleted AND effdate <= (now() AT TIME ZONE 'Asia/Manila')::date
    ORDER BY effdate DESC LIMIT 1) price ON true
LEFT JOIN LATERAL (SELECT sum(quantity) AS quantity,(array_agg(reorder_level ORDER BY movement_id DESC))[1] AS reorder_level
    FROM public.inventory_movement WHERE prodcode=p.prodcode) stock ON true;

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
        ((to_jsonb(NEW)->'catalog_archived') IS DISTINCT FROM (to_jsonb(OLD)->'catalog_archived')
         OR (to_jsonb(NEW)->'catalog_archive_only') IS DISTINCT FROM (to_jsonb(OLD)->'catalog_archive_only'))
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
    IF (to_jsonb(NEW) - '{is_deleted,stamp,catalog_archived,catalog_archive_only}'::text[]) IS DISTINCT FROM
       (to_jsonb(OLD) - '{is_deleted,stamp,catalog_archived,catalog_archive_only}'::text[])
       AND NOT app_private.has_right(v_edit) THEN
        RAISE EXCEPTION 'You do not have permission to edit this record.' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END
$$;

CREATE FUNCTION public.workspace_set_product_disposition(p_codes text[], p_disposition text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
    total integer;
    v_restore boolean := p_disposition = 'restore';
BEGIN
    PERFORM app_private.require_management_module('catalog');
    IF p_disposition IS NULL OR p_disposition NOT IN ('archive', 'delete', 'restore') THEN
        RAISE EXCEPTION 'Choose a valid product action.' USING ERRCODE = '22023';
    END IF;
    IF NOT app_private.has_right('delete_product') OR (v_restore AND app_private.current_role_code() <> 'superadmin') THEN
        RAISE EXCEPTION 'This product action is restricted.' USING ERRCODE = '42501';
    END IF;
    IF coalesce(cardinality(p_codes),0) NOT BETWEEN 1 AND 50
        OR cardinality(p_codes) <> (SELECT count(DISTINCT code) FROM unnest(p_codes) code) THEN
        RAISE EXCEPTION 'Choose one to fifty different products.' USING ERRCODE = '22023';
    END IF;
    -- Both dispositions retain the product and its dependent order records.
    UPDATE public.product
    SET catalog_archived = NOT v_restore, is_deleted = false,
        catalog_archive_only = p_disposition = 'archive'
    WHERE prodcode = ANY(p_codes) AND (is_deleted OR catalog_archived) = v_restore;
    GET DIAGNOSTICS total = ROW_COUNT;
    IF total <> cardinality(p_codes) THEN
        RAISE EXCEPTION 'Some products changed status. Reload the list and try again.' USING ERRCODE = '40001';
    END IF;
    RETURN total;
END
$$;

-- Keep existing callers of this RPC on the recoverable Delete/Restore path.
CREATE OR REPLACE FUNCTION public.workspace_archive_products(p_codes text[], p_restore boolean DEFAULT false)
RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path=''
AS $$
    SELECT public.workspace_set_product_disposition(p_codes, CASE p_restore
        WHEN true THEN 'restore' WHEN false THEN 'delete' END);
$$;

REVOKE ALL ON FUNCTION public.workspace_set_product_disposition(text[],text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_set_product_disposition(text[],text) TO authenticated;

COMMIT;
