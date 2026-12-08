BEGIN;

INSERT INTO public.rights_catalog (module_id, right_code, right_name, display_order, is_active)
SELECT m.module_id, v.right_code, v.right_name, v.display_order, true
FROM public.module AS m
CROSS JOIN (VALUES
    ('view_job_history', 'View Job History', 10),
    ('add_job_history', 'Add Job History', 11)
) AS v(right_code, right_name, display_order)
WHERE m.module_code = 'human_resources'
ON CONFLICT (module_id, right_code) DO UPDATE SET is_active = true
WHERE NOT rights_catalog.is_active;

INSERT INTO public.role_permission (role_id, right_id)
SELECT r.role_id, rc.right_id
FROM public.app_role AS r
CROSS JOIN public.rights_catalog AS rc
JOIN public.module AS m USING (module_id)
WHERE r.role_code = 'superadmin'
  AND m.module_code = 'human_resources'
  AND rc.right_code IN ('view_job_history', 'add_job_history')
  AND rc.is_active
ON CONFLICT (role_id, right_id) DO NOTHING;

COMMIT;
