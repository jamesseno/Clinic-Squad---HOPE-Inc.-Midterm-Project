BEGIN;

INSERT INTO public.module (module_code, module_name, description, display_order, is_active)
VALUES ('sales', 'Sales', 'Sales records and transactions.', 4, true)
ON CONFLICT (module_code) DO UPDATE
SET is_active = true
WHERE NOT public.module.is_active;

INSERT INTO public.rights_catalog (module_id, right_code, right_name, display_order, is_active)
SELECT m.module_id, rights.code, rights.name, rights.position, true
FROM public.module AS m
CROSS JOIN (VALUES
    ('edit_sale', 'Edit Sale', 2),
    ('view_sale_detail', 'View Sale Detail', 4)
) AS rights(code, name, position)
WHERE m.module_code = 'sales'
ON CONFLICT (module_id, right_code) DO UPDATE
SET is_active = true
WHERE NOT public.rights_catalog.is_active;

INSERT INTO public.role_permission (role_id, right_id)
SELECT r.role_id, rc.right_id
FROM public.app_role AS r
CROSS JOIN public.rights_catalog AS rc
JOIN public.module AS m USING (module_id)
WHERE r.role_code IN ('admin', 'superadmin')
  AND m.module_code = 'sales'
  AND rc.right_code IN ('edit_sale', 'view_sale_detail')
ON CONFLICT (role_id, right_id) DO NOTHING;

COMMIT;
