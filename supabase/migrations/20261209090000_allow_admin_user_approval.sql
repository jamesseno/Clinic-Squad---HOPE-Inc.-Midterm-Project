-- Keep the existing RLS scope for Admins and permit the approval transition.
CREATE OR REPLACE FUNCTION app_private.guard_app_user_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF app_private.current_role_code() = 'admin' AND (
        NEW.role_id IS DISTINCT FROM OLD.role_id
        OR (
            NEW.account_status IS DISTINCT FROM OLD.account_status
            AND NOT (
                OLD.account_status = 'pending'
                AND NEW.account_status = 'active'
                AND NOT OLD.is_blocked
                AND NOT NEW.is_blocked
            )
        )
    ) THEN
        RAISE EXCEPTION 'Admins cannot change user roles or make this approval status change';
    END IF;

    NEW.updated_at := now();
    RETURN NEW;
END
$$;
