-- Older projects may have the Sales module without this catalogue entry.
INSERT INTO public.rights_catalog (module_id, right_code, right_name, display_order, is_active)
SELECT module_id, 'view_sale_detail', 'View Sale Detail', 4, true
FROM public.module
WHERE module_code = 'sales'
ON CONFLICT (module_id, right_code) DO NOTHING;

-- The Sales list and Sale Detail both check the existing View Sale Detail right.
INSERT INTO public.role_permission (role_id, right_id)
SELECT r.role_id, rc.right_id
FROM public.app_role AS r
CROSS JOIN public.rights_catalog AS rc
JOIN public.module AS m USING (module_id)
WHERE r.role_code IN ('admin', 'superadmin')
  AND m.module_code = 'sales'
  AND rc.right_code = 'view_sale_detail'
  AND rc.is_active
ON CONFLICT (role_id, right_id) DO NOTHING;
