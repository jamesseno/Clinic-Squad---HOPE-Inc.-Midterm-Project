-- Preserve the HR write-only rights without widening salary/history reads.
DO $$
DECLARE
    v_audit_function regprocedure := to_regprocedure('app_private.trg_audit_log()');
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_roles AS migration_owner
        WHERE migration_owner.rolname = current_user
          AND (migration_owner.rolsuper OR migration_owner.rolbypassrls)
    ) THEN
        RAISE EXCEPTION 'The Job History write RPC migration must be installed by an RLS-bypassing owner.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc AS right_helper
        WHERE right_helper.oid = to_regprocedure('app_private.has_right(text)')
          AND right_helper.prosecdef
          AND right_helper.proconfig @> ARRAY['search_path=""']
    ) OR to_regprocedure('auth.uid()') IS NULL THEN
        RAISE EXCEPTION 'The secured app_private.has_right(text) and auth.uid() helpers are required.';
    END IF;

    IF v_audit_function IS NULL OR NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc AS audit_function
        JOIN pg_catalog.pg_roles AS audit_owner ON audit_owner.oid = audit_function.proowner
        WHERE audit_function.oid = v_audit_function::oid
          AND audit_function.prosecdef
          AND audit_function.proconfig @> ARRAY['search_path=pg_catalog']
          AND (audit_owner.rolsuper OR audit_owner.rolbypassrls)
          AND pg_catalog.has_table_privilege(
              audit_function.proowner,
              'public.audit_log',
              'INSERT'
          )
    ) THEN
        RAISE EXCEPTION 'The hardened app_private.trg_audit_log() function is required before Job History writes.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc AS actor_function
        WHERE actor_function.oid = 'public.audit_user()'::regprocedure
          AND actor_function.proconfig @> ARRAY['search_path=pg_catalog']
    ) THEN
        RAISE EXCEPTION 'The hardened public.audit_user() function is required before Job History writes.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_trigger AS audit_trigger
        WHERE audit_trigger.tgrelid = 'public.jobhistory'::regclass
          AND audit_trigger.tgname = 'jobhistory_aiu_audit'
          AND NOT audit_trigger.tgisinternal
          AND audit_trigger.tgenabled IN ('O', 'A')
          AND audit_trigger.tgfoid = v_audit_function::oid
    ) THEN
        RAISE EXCEPTION 'jobhistory_aiu_audit must use the hardened audit function and fire for normal writes.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_trigger AS action_trigger
        WHERE action_trigger.tgrelid = 'public.jobhistory'::regclass
          AND action_trigger.tgname = 'jobhistory_hr_guard'
          AND NOT action_trigger.tgisinternal
          AND action_trigger.tgenabled IN ('O', 'A')
          AND action_trigger.tgfoid = 'app_private.guard_hr_action()'::regprocedure
    ) THEN
        RAISE EXCEPTION 'The active HR action guard is required before Job History writes.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_trigger AS stamp_trigger
        WHERE stamp_trigger.tgrelid = 'public.jobhistory'::regclass
          AND stamp_trigger.tgname = 'jobhistory_biu_stamp'
          AND NOT stamp_trigger.tgisinternal
          AND stamp_trigger.tgenabled IN ('O', 'A')
          AND stamp_trigger.tgfoid = 'public.trg_set_stamp()'::regprocedure
    ) THEN
        RAISE EXCEPTION 'The active Job History stamp trigger is required before Job History writes.';
    END IF;
END
$$;

-- The base stamp trigger resolves audit_stamp() unqualified. Pin and qualify
-- both calls so these existing row triggers also work inside the RPCs' empty
-- search_path without adding public to a privileged function's path.
CREATE OR REPLACE FUNCTION public.audit_stamp(p_action text)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT pg_catalog.left(p_action, 7) || ' '
        || pg_catalog.left(public.audit_user(), 50) || ' '
        || pg_catalog.to_char(
            pg_catalog.now() AT TIME ZONE 'Asia/Manila',
            'YYYY-MM-DD HH12:MI AM'
        )
$$;

CREATE OR REPLACE FUNCTION public.trg_set_stamp()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.stamp := public.audit_stamp('ADD');
    ELSIF (pg_catalog.to_jsonb(OLD) - 'stamp') = (pg_catalog.to_jsonb(NEW) - 'stamp') THEN
        NEW.stamp := OLD.stamp;
    ELSIF NOT OLD.is_deleted AND NEW.is_deleted THEN
        NEW.stamp := public.audit_stamp('DELETE');
    ELSIF OLD.is_deleted AND NOT NEW.is_deleted THEN
        NEW.stamp := public.audit_stamp('RESTORE');
    ELSE
        NEW.stamp := public.audit_stamp('EDIT');
    END IF;
    RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION public.trg_set_stamp() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trg_set_stamp() TO authenticated, service_role;

-- The invoker view must expose only the latest non-deleted history effective
-- as of the Asia/Manila business date.
CREATE OR REPLACE VIEW public.employee_current_job
    WITH (security_invoker = true)
AS
SELECT DISTINCT ON (history.empno)
    history.empno,
    history.jobcode,
    job.jobdesc,
    history.deptcode,
    department.deptname,
    history.salary,
    history.effdate
FROM public.jobhistory AS history
JOIN public.job AS job ON job.jobcode = history.jobcode
LEFT JOIN public.department AS department ON department.deptcode = history.deptcode
WHERE NOT history.is_deleted
  AND history.effdate <= (pg_catalog.now() AT TIME ZONE 'Asia/Manila')::date
ORDER BY history.empno, history.effdate DESC;

ALTER VIEW public.employee_current_job SET (security_invoker = true);
REVOKE ALL ON public.employee_current_job FROM PUBLIC, anon;
GRANT SELECT ON public.employee_current_job TO authenticated, service_role;

-- RLS requires SELECT visibility to update a row. These exact-right RPCs let a
-- write-only caller mutate a keyed row without returning its protected values.
CREATE OR REPLACE FUNCTION public.update_job_history_salary(
    p_empno varchar,
    p_jobcode varchar,
    p_effdate date,
    p_salary numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF auth.uid() IS NULL OR NOT app_private.has_right('edit_job_history') THEN
        RAISE EXCEPTION 'You do not have permission to edit Job History.'
            USING ERRCODE = '42501';
    END IF;
    IF p_salary < 0 THEN
        RAISE EXCEPTION 'Salary must be non-negative.'
            USING ERRCODE = '23514';
    END IF;
    IF p_salary > 99999999.99 THEN
        RAISE EXCEPTION 'Salary exceeds the supported precision.'
            USING ERRCODE = '22003';
    END IF;

    UPDATE public.jobhistory AS history
    SET salary = p_salary
    WHERE history.empno = p_empno
      AND history.jobcode = p_jobcode
      AND history.effdate = p_effdate
      AND NOT history.is_deleted;
END
$$;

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
BEGIN
    IF auth.uid() IS NULL OR NOT app_private.has_right('delete_job_history') THEN
        RAISE EXCEPTION 'You do not have permission to delete or restore Job History.'
            USING ERRCODE = '42501';
    END IF;
    IF p_is_deleted IS NULL THEN
        RAISE EXCEPTION 'A Job History deletion state is required.'
            USING ERRCODE = '22004';
    END IF;

    UPDATE public.jobhistory AS history
    SET is_deleted = p_is_deleted
    WHERE history.empno = p_empno
      AND history.jobcode = p_jobcode
      AND history.effdate = p_effdate
      AND history.is_deleted IS DISTINCT FROM p_is_deleted;
END
$$;

REVOKE ALL ON FUNCTION public.update_job_history_salary(varchar, varchar, date, numeric)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_job_history_salary(varchar, varchar, date, numeric)
    TO authenticated;
REVOKE ALL ON FUNCTION public.set_job_history_deleted(varchar, varchar, date, boolean)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_job_history_deleted(varchar, varchar, date, boolean)
    TO authenticated;
