-- Keep Job History writes behind narrow RPCs now that direct API writes are
-- revoked. Parent locks serialize these writes with soft-delete operations.
CREATE OR REPLACE FUNCTION app_private.lock_active_job_history_parents(
    p_empno varchar,
    p_jobcode varchar,
    p_deptcode varchar
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_is_deleted boolean;
BEGIN
    -- Lock in the same order used by the Job History row guard.
    IF p_deptcode IS NOT NULL THEN
        SELECT department.is_deleted INTO v_is_deleted
        FROM public.department
        WHERE deptcode = p_deptcode
        FOR SHARE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Job History must reference an existing Department.'
                USING ERRCODE = '23503';
        ELSIF v_is_deleted THEN
            RAISE EXCEPTION 'Job History cannot reference an archived Department.'
                USING ERRCODE = '55000';
        END IF;
    END IF;

    SELECT employee.is_deleted INTO v_is_deleted
    FROM public.employee
    WHERE empno = p_empno
    FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Job History must reference an existing Employee.'
            USING ERRCODE = '23503';
    ELSIF v_is_deleted THEN
        RAISE EXCEPTION 'Job History cannot reference an archived Employee.'
            USING ERRCODE = '55000';
    END IF;

    SELECT job.is_deleted INTO v_is_deleted
    FROM public.job
    WHERE jobcode = p_jobcode
    FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Job History must reference an existing Job.'
            USING ERRCODE = '23503';
    ELSIF v_is_deleted THEN
        RAISE EXCEPTION 'Job History cannot reference an archived Job.'
            USING ERRCODE = '55000';
    END IF;
END
$$;

-- RLS must check Employee status without revealing its restricted columns.
CREATE OR REPLACE FUNCTION app_private.can_view_job_history_employee(p_empno varchar)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT (SELECT auth.uid()) IS NOT NULL
       AND app_private.has_right('view_job_history')
       AND (
            app_private.current_role_code() IN ('admin', 'superadmin')
            OR EXISTS (
                SELECT 1
                FROM public.employee AS employee
                WHERE employee.empno = p_empno
                  AND NOT employee.is_deleted
                  AND employee.sepdate IS NULL
            )
       )
$$;

REVOKE ALL ON FUNCTION app_private.can_view_job_history_employee(varchar)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.can_view_job_history_employee(varchar)
    TO authenticated;

-- The security-invoker current-job view needs these columns; RLS still gates rows.
GRANT SELECT (salary, is_deleted) ON public.jobhistory TO authenticated;

DROP POLICY IF EXISTS jobhistory_read ON public.jobhistory;
CREATE POLICY jobhistory_read
    ON public.jobhistory
    FOR SELECT
    TO authenticated
    USING (
        app_private.can_view_job_history_employee(empno)
        AND (
            NOT is_deleted
            OR app_private.current_role_code() IN ('admin', 'superadmin')
        )
    );

DROP POLICY IF EXISTS jobhistory_read_employee_status ON public.jobhistory;
CREATE POLICY jobhistory_read_employee_status
    ON public.jobhistory
    AS RESTRICTIVE
    FOR SELECT
    TO authenticated
    USING (
        app_private.can_view_job_history_employee(empno)
        AND (
            NOT is_deleted
            OR app_private.current_role_code() IN ('admin', 'superadmin')
        )
    );

REVOKE ALL ON FUNCTION app_private.lock_active_job_history_parents(varchar, varchar, varchar)
    FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE
    v_function_owner name;
BEGIN
    SELECT pg_catalog.pg_get_userbyid(proowner) INTO v_function_owner
    FROM pg_catalog.pg_proc
    WHERE oid = 'public.set_job_history_deleted(varchar,varchar,date,boolean)'::regprocedure;
    EXECUTE pg_catalog.format(
        'GRANT EXECUTE ON FUNCTION app_private.lock_active_job_history_parents(varchar, varchar, varchar) TO %I',
        v_function_owner
    );
END
$$;

CREATE OR REPLACE FUNCTION public.insert_job_history(
    p_empno varchar,
    p_jobcode varchar,
    p_effdate date,
    p_salary numeric,
    p_deptcode varchar
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF auth.uid() IS NULL OR NOT app_private.has_right('add_job_history') THEN
        RAISE EXCEPTION 'You do not have permission to add Job History.'
            USING ERRCODE = '42501';
    END IF;
    IF p_empno IS NULL OR pg_catalog.btrim(p_empno) = ''
       OR p_jobcode IS NULL OR pg_catalog.btrim(p_jobcode) = ''
       OR p_effdate IS NULL THEN
        RAISE EXCEPTION 'Employee, Job, and effective date are required.'
            USING ERRCODE = '22004';
    END IF;
    IF p_salary IS NULL THEN
        RAISE EXCEPTION 'Salary is required.'
            USING ERRCODE = '22004';
    ELSIF p_salary < 0 THEN
        RAISE EXCEPTION 'Salary must be non-negative.'
            USING ERRCODE = '23514';
    ELSIF p_salary > 99999999.99 THEN
        RAISE EXCEPTION 'Salary exceeds the supported precision.'
            USING ERRCODE = '22003';
    END IF;

    PERFORM app_private.lock_active_job_history_parents(
        p_empno, p_jobcode, p_deptcode
    );

    INSERT INTO public.jobhistory(empno, jobcode, effdate, salary, deptcode)
    VALUES (p_empno, p_jobcode, p_effdate, p_salary, p_deptcode);
END
$$;

CREATE OR REPLACE FUNCTION public.update_job_history(
    p_empno varchar,
    p_old_jobcode varchar,
    p_old_effdate date,
    p_jobcode varchar,
    p_effdate date,
    p_salary numeric,
    p_deptcode varchar
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF auth.uid() IS NULL
       OR NOT app_private.has_right('edit_job_history')
       OR NOT app_private.has_right('view_job_history') THEN
        RAISE EXCEPTION 'You do not have permission to edit Job History details.'
            USING ERRCODE = '42501';
    END IF;
    IF p_empno IS NULL OR pg_catalog.btrim(p_empno) = ''
       OR p_old_jobcode IS NULL OR pg_catalog.btrim(p_old_jobcode) = ''
       OR p_old_effdate IS NULL
       OR p_jobcode IS NULL OR pg_catalog.btrim(p_jobcode) = ''
       OR p_effdate IS NULL THEN
        RAISE EXCEPTION 'Current and replacement Employee, Job, and effective date keys are required.'
            USING ERRCODE = '22004';
    END IF;
    IF p_salary IS NULL THEN
        RAISE EXCEPTION 'Salary is required.'
            USING ERRCODE = '22004';
    ELSIF p_salary < 0 THEN
        RAISE EXCEPTION 'Salary must be non-negative.'
            USING ERRCODE = '23514';
    ELSIF p_salary > 99999999.99 THEN
        RAISE EXCEPTION 'Salary exceeds the supported precision.'
            USING ERRCODE = '22003';
    END IF;

    PERFORM app_private.lock_active_job_history_parents(
        p_empno, p_jobcode, p_deptcode
    );

    UPDATE public.jobhistory AS history
    SET jobcode = p_jobcode,
        effdate = p_effdate,
        salary = p_salary,
        deptcode = p_deptcode
    WHERE history.empno = p_empno
      AND history.jobcode = p_old_jobcode
      AND history.effdate = p_old_effdate
      AND NOT history.is_deleted;
END
$$;

-- A restore reactivates a child, so it takes the same parent locks and rejects
-- archived references. Delete behavior and its right remain unchanged.
CREATE OR REPLACE FUNCTION public.set_job_history_deleted(
    p_empno varchar,
    p_jobcode varchar,
    p_effdate date,
    p_is_deleted boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_deptcode varchar;
BEGIN
    IF auth.uid() IS NULL OR NOT app_private.has_right('delete_job_history') THEN
        RAISE EXCEPTION 'You do not have permission to delete or restore Job History.'
            USING ERRCODE = '42501';
    END IF;
    IF p_is_deleted IS NULL THEN
        RAISE EXCEPTION 'A Job History deletion state is required.'
            USING ERRCODE = '22004';
    END IF;
    IF NOT p_is_deleted
       AND COALESCE(app_private.current_role_code(), '') NOT IN ('admin', 'superadmin') THEN
        RAISE EXCEPTION 'Only an Admin or Superadmin can restore Job History.'
            USING ERRCODE = '42501';
    END IF;

    IF NOT p_is_deleted THEN
        SELECT history.deptcode INTO v_deptcode
        FROM public.jobhistory AS history
        WHERE history.empno = p_empno
          AND history.jobcode = p_jobcode
          AND history.effdate = p_effdate
          AND history.is_deleted
        FOR UPDATE;

        IF FOUND THEN
            PERFORM app_private.lock_active_job_history_parents(
                p_empno, p_jobcode, v_deptcode
            );
        END IF;
    END IF;

    UPDATE public.jobhistory AS history
    SET is_deleted = p_is_deleted
    WHERE history.empno = p_empno
      AND history.jobcode = p_jobcode
      AND history.effdate = p_effdate
      AND history.is_deleted IS DISTINCT FROM p_is_deleted;
END
$$;

REVOKE ALL ON FUNCTION public.insert_job_history(varchar, varchar, date, numeric, varchar)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.insert_job_history(varchar, varchar, date, numeric, varchar)
    TO authenticated;
REVOKE ALL ON FUNCTION public.update_job_history(varchar, varchar, date, varchar, date, numeric, varchar)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_job_history(varchar, varchar, date, varchar, date, numeric, varchar)
    TO authenticated;
REVOKE ALL ON FUNCTION public.set_job_history_deleted(varchar, varchar, date, boolean)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_job_history_deleted(varchar, varchar, date, boolean)
    TO authenticated;
