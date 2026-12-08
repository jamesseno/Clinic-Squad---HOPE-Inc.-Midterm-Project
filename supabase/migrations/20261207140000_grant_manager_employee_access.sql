BEGIN;

INSERT INTO public.module (module_code, module_name, description, display_order, is_active)
VALUES ('human_resources', 'Human Resources', 'Human resources records.', 3, true)
ON CONFLICT (module_code) DO UPDATE SET is_active = true
WHERE NOT module.is_active;

INSERT INTO public.rights_catalog (module_id, right_code, right_name, display_order, is_active)
SELECT m.module_id, v.right_code, v.right_name, v.display_order, true
FROM public.module AS m
CROSS JOIN (VALUES
    ('add_employee', 'Add Employee', 7),
    ('edit_employee', 'Edit Employee', 8),
    ('delete_employee', 'Delete Employee', 9)
) AS v(right_code, right_name, display_order)
WHERE m.module_code = 'human_resources'
ON CONFLICT (module_id, right_code) DO UPDATE SET is_active = true
WHERE NOT rights_catalog.is_active;

INSERT INTO public.role_permission (role_id, right_id)
SELECT r.role_id, rc.right_id
FROM public.app_role AS r
CROSS JOIN public.rights_catalog AS rc
JOIN public.module AS m USING (module_id)
WHERE r.role_code IN ('admin', 'superadmin')
  AND m.module_code = 'human_resources'
  AND rc.is_active
  AND rc.right_code IN ('add_employee', 'edit_employee', 'delete_employee')
ON CONFLICT (role_id, right_id) DO NOTHING;

COMMIT;
