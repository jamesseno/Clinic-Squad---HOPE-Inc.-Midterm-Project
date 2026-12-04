-- #266 / #88: check the locked Employee row, not an earlier API status lookup.
CREATE FUNCTION app_private.guard_inactive_employee_content()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
    IF OLD.is_deleted
       AND (to_jsonb(NEW)-'is_deleted'-'stamp') IS DISTINCT FROM (to_jsonb(OLD)-'is_deleted'-'stamp') THEN
        RAISE EXCEPTION 'Employee is inactive.' USING ERRCODE='55000';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app_private.guard_inactive_employee_content() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER employee_ab_active_guard
    BEFORE UPDATE ON public.employee
    FOR EACH ROW EXECUTE FUNCTION app_private.guard_inactive_employee_content();
