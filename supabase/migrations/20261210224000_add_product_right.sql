BEGIN;

-- Older deployments may have the Product module without this seed entry.
INSERT INTO public.rights_catalog (module_id, right_code, right_name, display_order, is_active)
SELECT module_id, 'add_product', 'Add Product', 1, true
FROM public.module
WHERE module_code = 'product'
ON CONFLICT (module_id, right_code) DO NOTHING;

COMMIT;
