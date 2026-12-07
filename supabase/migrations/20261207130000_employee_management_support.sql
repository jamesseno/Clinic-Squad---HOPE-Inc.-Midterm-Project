-- Employee and Job History routes authorize the account before using these
-- server-only reads. Employee writes continue to use the authenticated session.
GRANT SELECT (empno, firstname, lastname, gender, hiredate, sepdate, is_deleted, stamp)
ON public.employee TO service_role;

GRANT SELECT (empno, jobcode, deptcode, effdate, salary, is_deleted)
ON public.jobhistory TO service_role;

-- Validate date changes on the locked row, including concurrent partial edits.
CREATE FUNCTION app_private.check_employee_employment_dates()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (NEW.hiredate, NEW.sepdate) IS NOT DISTINCT FROM (OLD.hiredate, OLD.sepdate) THEN
            RETURN NEW;
        END IF;
    END IF;

    IF NEW.sepdate < NEW.hiredate THEN
        RAISE EXCEPTION 'Separation date cannot be before the hire date.'
            USING ERRCODE = '23514', CONSTRAINT = 'employee_employment_dates';
    END IF;
    RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION app_private.check_employee_employment_dates()
FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER employee_employment_dates
    BEFORE INSERT OR UPDATE OF hiredate, sepdate ON public.employee
    FOR EACH ROW EXECUTE FUNCTION app_private.check_employee_employment_dates();
