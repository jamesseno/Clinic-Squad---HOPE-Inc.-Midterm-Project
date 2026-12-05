DO $$
DECLARE
    v_department oid := pg_catalog.to_regclass('public.department')::oid;
    v_summary oid := pg_catalog.to_regclass('public.department_summary')::oid;
    v_authenticated oid;
    v_hr_guard oid := pg_catalog.to_regprocedure('app_private.guard_hr_action()');
BEGIN
    SELECT oid INTO v_authenticated
    FROM pg_catalog.pg_roles
    WHERE rolname = 'authenticated';

    IF v_department IS NULL OR v_summary IS NULL OR v_authenticated IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE oid = v_summary AND relkind = 'v')
       OR pg_catalog.to_regprocedure('app_private.has_right(text)') IS NULL
       OR v_hr_guard IS NULL THEN
        RAISE EXCEPTION 'Apply the HR Department RLS and action-guard migration before this view fix.'
            USING ERRCODE = '55000';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_class
        WHERE oid = v_department AND relrowsecurity AND NOT relforcerowsecurity
    ) THEN
        RAISE EXCEPTION 'Department RLS is not enabled; refusing to change department_summary.'
            USING ERRCODE = '55000';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_trigger
        WHERE tgrelid = v_department
          AND tgname = 'department_hr_guard'
          AND tgfoid = v_hr_guard
          AND tgenabled = 'O'
          AND tgtype = 23
          AND tgqual IS NULL
          AND tgnargs = 0
          AND NOT tgisinternal
    ) THEN
        RAISE EXCEPTION 'Department action guard must be enabled for BEFORE ROW INSERT OR UPDATE.'
            USING ERRCODE = '55000';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_policy AS p
        WHERE p.polrelid = v_department
          AND p.polname = 'department_read'
          AND p.polpermissive
          AND p.polcmd = 'r'
          AND p.polroles = ARRAY[v_authenticated]
          AND p.polwithcheck IS NULL
          -- Also accept the history-scoped catalog lookup added by the Job History privacy migration.
          AND pg_catalog.lower(pg_catalog.regexp_replace(
                pg_catalog.pg_get_expr(p.polqual, p.polrelid), '[[:space:]]+', '', 'g'
              )) = ANY (ARRAY[$read$(app_private.has_right('view_department'::text)orapp_private.has_right('add_department'::text)orapp_private.has_right('edit_department'::text)orapp_private.has_right('delete_department'::text))$read$, $read$(app_private.has_right('view_department'::text)orapp_private.has_right('add_department'::text)orapp_private.has_right('edit_department'::text)orapp_private.has_right('delete_department'::text)or(app_private.has_right('view_job_history'::text)and(exists(select1fromjobhistoryhistorywhere(((history.deptcode)::text=(department.deptcode)::text)and((nothistory.is_deleted)or(app_private.current_role_code()=any(array['admin'::text,'superadmin'::text]))))))))$read$])
    ) OR NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_policy AS p
        WHERE p.polrelid = v_department
          AND p.polname = 'department_add'
          AND p.polpermissive
          AND p.polcmd = 'a'
          AND p.polroles = ARRAY[v_authenticated]
          AND p.polqual IS NULL
          AND pg_catalog.lower(pg_catalog.regexp_replace(
                pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid), '[[:space:]]+', '', 'g'
              )) = $add$app_private.has_right('add_department'::text)$add$
    ) OR NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_policy AS p
        WHERE p.polrelid = v_department
          AND p.polname = 'department_update'
          AND p.polpermissive
          AND p.polcmd = 'w'
          AND p.polroles = ARRAY[v_authenticated]
          AND pg_catalog.lower(pg_catalog.regexp_replace(
                pg_catalog.pg_get_expr(p.polqual, p.polrelid), '[[:space:]]+', '', 'g'
              )) = $update$(app_private.has_right('edit_department'::text)orapp_private.has_right('delete_department'::text))$update$
          AND pg_catalog.lower(pg_catalog.regexp_replace(
                pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid), '[[:space:]]+', '', 'g'
              )) = $update$(app_private.has_right('edit_department'::text)orapp_private.has_right('delete_department'::text))$update$
    ) THEN
        RAISE EXCEPTION 'Department RLS policies do not match the pinned HR action-right contract.'
            USING ERRCODE = '55000';
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_catalog.pg_policy AS p
        WHERE p.polrelid = v_department
          AND p.polpermissive
          AND p.polname NOT IN ('department_read', 'department_add', 'department_update')
    ) THEN
        RAISE EXCEPTION 'Unexpected permissive Department RLS policy; refusing to change department_summary.'
            USING ERRCODE = '55000';
    END IF;
END;
$$;

-- The owner-executed view serves the active-user lookup contract; keep its row and column scope explicit.
CREATE OR REPLACE VIEW public.department_summary
    WITH (security_barrier = true, security_invoker = false)
AS
SELECT d.deptcode, d.deptname,
  (
    SELECT count(*)
    FROM public.employee AS e
    JOIN public.jobhistory AS jh
      ON jh.empno = e.empno
     AND NOT jh.is_deleted
    WHERE jh.deptcode = d.deptcode
      AND jh.effdate = (
          SELECT max(jh2.effdate)
          FROM public.jobhistory AS jh2
          WHERE jh2.empno = jh.empno
            AND NOT jh2.is_deleted
      )
  ) AS employee_count
FROM public.department AS d
WHERE NOT d.is_deleted
  AND EXISTS (
      SELECT 1
      FROM public.app_user AS u
      WHERE u.id = auth.uid()
        AND u.account_status = 'active'
        AND NOT u.is_blocked
  );

REVOKE ALL PRIVILEGES ON TABLE public.department_summary
    FROM PUBLIC, anon, authenticated;
REVOKE SELECT (deptcode, deptname, employee_count)
    ON TABLE public.department_summary FROM PUBLIC, anon, authenticated;
GRANT SELECT (deptcode, deptname)
    ON TABLE public.department_summary TO authenticated;
