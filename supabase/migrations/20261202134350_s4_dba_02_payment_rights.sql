-- S4-DBA-02: provision the Payment rights used by the existing Sales guards.
-- The earlier Sales migration can run before seed.sql creates the Sales module,
-- so repeat these rights here for already-seeded projects receiving db push.
WITH payment_rights (right_code, right_name, display_order) AS (
    VALUES
        ('view_payment', 'View Payment', 8),
        ('add_payment', 'Add Payment', 9),
        ('edit_payment', 'Edit Payment', 10),
        ('delete_payment', 'Delete Payment', 11)
)
INSERT INTO public.rights_catalog (
    module_id, right_code, right_name, description, display_order, is_active
)
SELECT m.module_id, pr.right_code, pr.right_name,
       pr.right_name || ' action for the ' || m.module_name || ' module.',
       pr.display_order, true
FROM payment_rights AS pr
JOIN public.module AS m ON m.module_code = 'sales'
ON CONFLICT (module_id, right_code) DO UPDATE
SET right_name = EXCLUDED.right_name,
    description = EXCLUDED.description,
    display_order = EXCLUDED.display_order,
    is_active = EXCLUDED.is_active;

-- Admin Payment access remains per user, matching seed.sql's role defaults.
DELETE FROM public.role_permission AS rp
USING public.app_role AS r,
      public.rights_catalog AS rc,
      public.module AS m
WHERE rp.role_id = r.role_id
  AND rp.right_id = rc.right_id
  AND rc.module_id = m.module_id
  AND r.role_code = 'admin'
  AND m.module_code = 'sales'
  AND rc.right_code IN (
      'view_payment', 'add_payment', 'edit_payment', 'delete_payment'
  );

INSERT INTO public.role_permission (role_id, right_id)
SELECT r.role_id, rc.right_id
FROM public.app_role AS r
JOIN public.rights_catalog AS rc ON rc.right_code IN (
    'view_payment', 'add_payment', 'edit_payment', 'delete_payment'
)
JOIN public.module AS m
  ON m.module_id = rc.module_id
 AND m.module_code = 'sales'
WHERE r.role_code = 'superadmin'
  AND rc.is_active
ON CONFLICT (role_id, right_id) DO NOTHING;
