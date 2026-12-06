-- Delete the Auth account and its dependent workspace access in one transaction.
CREATE OR REPLACE FUNCTION public.delete_managed_user(p_target_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_actor_id uuid := auth.uid();
    v_actor_role text;
    v_target_role text;
BEGIN
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Sign in to continue.' USING ERRCODE = '42501';
    END IF;

    -- Serialize against concurrent role and status changes before checking scope.
    PERFORM id
    FROM public.app_user
    WHERE id IN (v_actor_id, p_target_id)
    ORDER BY id
    FOR UPDATE;

    SELECT r.role_code INTO v_actor_role
    FROM public.app_user AS u
    JOIN public.app_role AS r ON r.role_id = u.role_id
    WHERE u.id = v_actor_id AND u.account_status = 'active' AND NOT u.is_blocked;

    IF v_actor_role IS NULL OR v_actor_role NOT IN ('admin', 'superadmin') THEN
        RAISE EXCEPTION 'You do not have access to delete users.' USING ERRCODE = '42501';
    END IF;

    SELECT r.role_code INTO v_target_role
    FROM public.app_user AS u
    JOIN public.app_role AS r ON r.role_id = u.role_id
    WHERE u.id = p_target_id;

    IF v_target_role IS NULL OR (v_actor_role = 'admin' AND v_target_role <> 'user') THEN
        RAISE EXCEPTION 'User not found.' USING ERRCODE = 'P0002';
    END IF;

    IF v_target_role NOT IN ('user', 'admin') OR v_actor_id = p_target_id THEN
        RAISE EXCEPTION 'This account cannot be deleted.' USING ERRCODE = '23514';
    END IF;

    DELETE FROM auth.users WHERE id = p_target_id;

    INSERT INTO public.audit_log (table_name, action, record_key, action_by)
    VALUES ('app_user', 'DELETE', p_target_id::text, public.audit_user());
END;
$$;

REVOKE ALL ON FUNCTION public.delete_managed_user(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_managed_user(uuid) TO authenticated;
