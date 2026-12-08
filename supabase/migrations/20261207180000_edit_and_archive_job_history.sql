BEGIN;

CREATE OR REPLACE FUNCTION public.edit_employee_job_history(
    p_empno varchar, p_jobcode varchar, p_effdate date, p_changes jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_jobcode varchar;
    v_effdate date;
    v_salary numeric;
    v_deptcode varchar;
BEGIN
    IF NOT app_private.has_right('edit_job_history') THEN
        RAISE EXCEPTION 'You cannot edit job history.' USING ERRCODE = '42501';
    END IF;

    v_jobcode := p_changes->>'jobcode';
    v_effdate := (p_changes->>'effdate')::date;
    v_salary := (p_changes->>'salary')::numeric;
    v_deptcode := NULLIF(p_changes->>'deptcode', '');

    IF p_changes IS NULL OR jsonb_typeof(p_changes) <> 'object' OR p_changes = '{}'::jsonb
       OR p_changes - ARRAY['jobcode','effdate','salary','deptcode'] <> '{}'::jsonb
       OR (p_changes ? 'jobcode' AND (v_jobcode IS NULL OR char_length(v_jobcode) NOT BETWEEN 1 AND 4))
       OR (p_changes ? 'effdate' AND (v_effdate IS NULL OR NOT isfinite(v_effdate)))
       OR (p_changes ? 'salary' AND (v_salary IS NULL OR NOT (v_salary BETWEEN 0 AND 99999999.99)
                                   OR v_salary <> round(v_salary, 2)))
       OR char_length(v_deptcode) > 3 THEN
        RAISE EXCEPTION 'Invalid job history changes.' USING ERRCODE = '22023';
    END IF;

    UPDATE public.jobhistory AS h
    SET jobcode = COALESCE(v_jobcode, h.jobcode),
        effdate = COALESCE(v_effdate, h.effdate),
        salary = COALESCE(v_salary, h.salary),
        deptcode = CASE WHEN p_changes ? 'deptcode' THEN v_deptcode ELSE h.deptcode END
    WHERE h.empno = p_empno AND h.jobcode = p_jobcode AND h.effdate = p_effdate AND NOT h.is_deleted;
    RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_employee_job_history_archived(
    p_empno varchar, p_jobcode varchar, p_effdate date, p_archived boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT app_private.has_right('delete_job_history') THEN
        RAISE EXCEPTION 'You cannot change job history archive status.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.jobhistory AS h
    SET is_deleted = p_archived
    WHERE h.empno = p_empno AND h.jobcode = p_jobcode AND h.effdate = p_effdate
      AND h.is_deleted <> p_archived;
    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.edit_employee_job_history(varchar, varchar, date, jsonb),
    public.set_employee_job_history_archived(varchar, varchar, date, boolean)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.edit_employee_job_history(varchar, varchar, date, jsonb),
    public.set_employee_job_history_archived(varchar, varchar, date, boolean)
TO authenticated;

-- Restore the Superadmin defaults on projects with an incomplete HR catalogue.
INSERT INTO public.rights_catalog (module_id, right_code, right_name, display_order, is_active)
SELECT m.module_id, v.right_code, v.right_name, v.display_order, true
FROM public.module AS m
CROSS JOIN (VALUES
    ('edit_job_history', 'Edit Job History', 12),
    ('delete_job_history', 'Delete Job History', 13)
) AS v(right_code, right_name, display_order)
WHERE m.module_code = 'human_resources'
ON CONFLICT (module_id, right_code) DO UPDATE SET is_active = true
WHERE NOT rights_catalog.is_active;

INSERT INTO public.role_permission (role_id, right_id)
SELECT r.role_id, rc.right_id
FROM public.app_role AS r
CROSS JOIN public.rights_catalog AS rc
JOIN public.module AS m USING (module_id)
WHERE r.role_code = 'superadmin' AND m.module_code = 'human_resources'
  AND rc.right_code IN ('edit_job_history', 'delete_job_history') AND rc.is_active
ON CONFLICT (role_id, right_id) DO NOTHING;

COMMIT;
