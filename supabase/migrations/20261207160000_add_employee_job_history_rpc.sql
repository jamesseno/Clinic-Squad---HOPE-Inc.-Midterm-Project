-- Add a single assignment through the existing permission and audit triggers.
CREATE OR REPLACE FUNCTION public.add_employee_job_history(
    p_empno varchar, p_jobcode varchar, p_effdate date, p_salary numeric, p_deptcode varchar
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT app_private.has_right('add_job_history') THEN
        RAISE EXCEPTION 'You cannot add job history.' USING ERRCODE = '42501';
    END IF;
    IF p_empno IS NULL OR p_jobcode IS NULL OR p_effdate IS NULL OR p_salary IS NULL
       OR NOT pg_catalog.isfinite(p_effdate)
       OR NOT (p_salary BETWEEN 0 AND 99999999.99)
       OR p_salary <> pg_catalog.round(p_salary, 2) THEN
        RAISE EXCEPTION 'Invalid job history entry.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
    VALUES (p_empno, p_jobcode, p_effdate, p_salary, p_deptcode);
END;
$$;

REVOKE ALL ON FUNCTION public.add_employee_job_history(varchar, varchar, date, numeric, varchar)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.add_employee_job_history(varchar, varchar, date, numeric, varchar)
TO authenticated;

-- The form's lookups use these read-only columns after checking the caller's rights.
GRANT SELECT (jobcode, jobdesc, is_deleted) ON public.job TO service_role;
GRANT SELECT (deptcode, deptname, is_deleted) ON public.department TO service_role;
