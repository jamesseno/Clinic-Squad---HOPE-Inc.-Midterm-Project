-- Apply after 20261125090000_sprint3_hr_access.sql.
-- Write/delete rights must not grant Job History or salary read access.
DROP POLICY IF EXISTS jobhistory_read ON public.jobhistory;
CREATE POLICY jobhistory_read
    ON public.jobhistory
    FOR SELECT
    TO authenticated
    USING (
        app_private.has_right('view_job_history')
        AND (
            NOT is_deleted
            OR app_private.current_role_code() IN ('admin', 'superadmin')
        )
    );

ALTER VIEW public.employee_current_job SET (security_invoker = true);
REVOKE ALL ON public.employee_current_job FROM PUBLIC, anon;
GRANT SELECT ON public.employee_current_job TO authenticated, service_role;

-- Permit history viewers to resolve only catalog rows referenced by history
-- visible to their role: Users see active rows; Admin/Superadmin see retained
-- rows including soft-deleted. Separate catalog rights retain their access.
DROP POLICY IF EXISTS department_read ON public.department;
CREATE POLICY department_read
    ON public.department
    FOR SELECT
    TO authenticated
    USING (
        app_private.has_right('view_department')
        OR app_private.has_right('add_department')
        OR app_private.has_right('edit_department')
        OR app_private.has_right('delete_department')
        OR (
            app_private.has_right('view_job_history')
            AND EXISTS (
                SELECT 1
                FROM public.jobhistory AS history
                WHERE history.deptcode = department.deptcode
                  AND (
                      NOT history.is_deleted
                      OR app_private.current_role_code() IN ('admin', 'superadmin')
                  )
            )
        )
    );

DROP POLICY IF EXISTS job_read ON public.job;
CREATE POLICY job_read
    ON public.job
    FOR SELECT
    TO authenticated
    USING (
        app_private.has_right('view_job')
        OR app_private.has_right('add_job')
        OR app_private.has_right('edit_job')
        OR app_private.has_right('delete_job')
        OR (
            app_private.has_right('view_job_history')
            AND EXISTS (
                SELECT 1
                FROM public.jobhistory AS history
                WHERE history.jobcode = job.jobcode
                  AND (
                      NOT history.is_deleted
                      OR app_private.current_role_code() IN ('admin', 'superadmin')
                  )
            )
        )
    );
