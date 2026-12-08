-- The current-position view uses the permissions of the server role that reads it.
GRANT SELECT ON public.employee_current_position TO service_role;
GRANT SELECT (empno, firstname, lastname, gender, hiredate, sepdate, is_deleted, stamp)
ON public.employee TO service_role;
GRANT SELECT (empno, jobcode, deptcode, effdate, salary, is_deleted)
ON public.jobhistory TO service_role;
GRANT SELECT (jobcode, jobdesc, is_deleted)
ON public.job TO service_role;
GRANT SELECT (deptcode, deptname, is_deleted)
ON public.department TO service_role;
