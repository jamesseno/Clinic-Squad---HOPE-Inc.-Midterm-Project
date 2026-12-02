-- Provision seeded report permissions for databases that do not rerun seed.sql.
INSERT INTO public.module (module_code, module_name, description, display_order, is_active)
VALUES ('reports', 'Reports', 'Saved reports and report outputs.', 5, true)
ON CONFLICT (module_code) DO NOTHING;

WITH report_rights (right_code, right_name, display_order) AS (
    VALUES
        ('top_customers', 'Top Customers', 1),
        ('product_master_list', 'Product Master List', 2),
        ('top_products', 'Top Products', 3),
        ('active_employees', 'Active Employees', 4),
        ('all_employees', 'All Employees', 5),
        ('employee_job_history', 'Employee Job History', 6),
        ('top_sales', 'Top Sales', 7)
)
INSERT INTO public.rights_catalog (
    module_id, right_code, right_name, description, display_order, is_active
)
SELECT m.module_id, rr.right_code, rr.right_name,
       rr.right_name || ' action for the ' || m.module_name || ' module.',
       rr.display_order, true
FROM report_rights AS rr
JOIN public.module AS m ON m.module_code = 'reports'
ON CONFLICT (module_id, right_code) DO UPDATE
SET right_name = EXCLUDED.right_name,
    description = EXCLUDED.description,
    display_order = EXCLUDED.display_order,
    is_active = EXCLUDED.is_active;

-- Preserve the seed's all-rights Superadmin default; Admin and User grants
-- remain unchanged, and per-user user_permission rows are never touched.
INSERT INTO public.role_permission (role_id, right_id)
SELECT r.role_id, rc.right_id
FROM public.app_role AS r
CROSS JOIN public.rights_catalog AS rc
JOIN public.module AS m ON m.module_id = rc.module_id
WHERE r.role_code = 'superadmin'
  AND m.module_code = 'reports'
  AND rc.is_active
ON CONFLICT (role_id, right_id) DO NOTHING;
