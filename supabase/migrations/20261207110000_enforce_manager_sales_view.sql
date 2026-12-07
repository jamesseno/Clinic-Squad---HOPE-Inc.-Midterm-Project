-- Active managers may read Sales even if the catalogue grant is missing.
CREATE OR REPLACE FUNCTION app_private.has_right(p_right_code text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.app_user AS u
        JOIN public.app_role AS r USING (role_id)
        WHERE u.id = auth.uid()
          AND u.account_status = 'active'
          AND NOT u.is_blocked
          AND (
              (p_right_code = 'view_sale_detail' AND r.role_code IN ('admin', 'superadmin'))
              OR EXISTS (
                  SELECT 1
                  FROM public.rights_catalog AS rc
                  WHERE rc.right_code = p_right_code
                    AND rc.is_active
                    AND (
                        EXISTS (
                            SELECT 1 FROM public.role_permission AS rp
                            WHERE rp.role_id = r.role_id AND rp.right_id = rc.right_id
                        )
                        OR EXISTS (
                            SELECT 1 FROM public.user_permission AS up
                            WHERE up.user_id = u.id AND up.right_id = rc.right_id AND NOT up.is_deleted
                        )
                    )
              )
          )
    )
$$;
