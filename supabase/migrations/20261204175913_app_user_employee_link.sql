-- Issue #86: optional identity metadata, never an HR permission grant.
ALTER TABLE public.app_user
    ADD COLUMN empno VARCHAR(5)
    REFERENCES public.employee(empno) ON DELETE SET NULL;

CREATE INDEX app_user_empno_idx ON public.app_user (empno);

CREATE FUNCTION app_private.guard_app_user_employee_link()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
    -- NULL preserves registration and FK cleanup; UPDATE access stays with RLS.
    IF NEW.empno IS NULL THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.empno IS NOT DISTINCT FROM OLD.empno THEN
        RETURN NEW;
    END IF;
    IF coalesce(app_private.current_role_code(), '') NOT IN ('admin', 'superadmin') THEN
        RAISE EXCEPTION 'Only active managers can assign an employee link'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION app_private.guard_app_user_employee_link()
    FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER app_user_employee_link_guard
    BEFORE INSERT OR UPDATE OF empno ON public.app_user
    FOR EACH ROW EXECUTE FUNCTION app_private.guard_app_user_employee_link();
