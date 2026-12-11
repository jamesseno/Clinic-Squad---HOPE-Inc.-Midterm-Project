BEGIN;

INSERT INTO public.rights_catalog (module_id, right_code, right_name, display_order, is_active)
SELECT m.module_id, rights.code, rights.name, rights.position, true
FROM public.module AS m
CROSS JOIN (VALUES
    ('view_product_history', 'View Product History', 4),
    ('view_archive_history', 'View Archive History', 5)
) AS rights(code, name, position)
WHERE m.module_code = 'product'
ON CONFLICT (module_id, right_code) DO NOTHING;

COMMIT;
