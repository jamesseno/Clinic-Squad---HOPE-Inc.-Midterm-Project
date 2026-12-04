-- #266: common HR authorization only. Shaped administrative/sensitive reads
-- remain in the Employee and Job History API tasks (#84/#241).
DO $$
DECLARE t text; right_suffix text;
BEGIN
    FOR t,right_suffix IN SELECT * FROM (VALUES
        ('department','department'), ('job','job'),
        ('employee','employee'), ('jobhistory','job_history')
    ) AS hr(table_name,right_name)
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
        EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated',t);
        IF t <> 'jobhistory' THEN
            EXECUTE format('GRANT INSERT, UPDATE ON public.%I TO authenticated',t);
        END IF;
        -- Base active views use owner permissions and expose every column.
        EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated',t||'_active');
        EXECUTE format('ALTER VIEW public.%I SET (security_invoker = true)',t||'_active');
        IF t = 'jobhistory' THEN
            EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
                USING (app_private.has_right(''view_job_history'')
                  AND (NOT is_deleted OR app_private.has_right(''delete_job_history'')))',t||'_read_by_right',t);
        ELSE
            EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
                USING ((app_private.has_right(%L) OR app_private.has_right(%L) OR app_private.has_right(%L))
                  AND (NOT is_deleted OR app_private.has_right(%L)))',
                t||'_read_by_right',t,'add_'||right_suffix,'edit_'||right_suffix,
                'delete_'||right_suffix,'delete_'||right_suffix);
        END IF;
        EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated
            WITH CHECK (app_private.has_right(%L))',t||'_add_by_right',t,'add_'||right_suffix);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated
            USING (app_private.has_right(%L) OR app_private.has_right(%L))
            WITH CHECK (app_private.has_right(%L) OR app_private.has_right(%L))',
            t||'_update_by_right',t,'edit_'||right_suffix,'delete_'||right_suffix,
            'edit_'||right_suffix,'delete_'||right_suffix);
    END LOOP;
END $$;

-- Job History direct writes remain revoked: #241 owns its protected write RPCs.
-- Column grants support key-filtered writes without exposing birthdate, salary,
-- Status or Stamp. Job History reads still require view_job_history.
GRANT SELECT (deptcode, deptname) ON public.department TO authenticated;
GRANT SELECT (jobcode, jobdesc) ON public.job TO authenticated;
GRANT SELECT (empno, lastname, firstname, gender, hiredate, sepdate)
    ON public.employee TO authenticated;
GRANT SELECT (empno, jobcode, effdate, deptcode) ON public.jobhistory TO authenticated;

CREATE FUNCTION app_private.guard_hr_action()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE right_suffix text;
BEGIN
    -- Migrations and seed.sql run as the table owner without an app_user.
    -- Require the direct owner session so SET ROLE and API security-definer
    -- calls still pass through the application-right checks below.
    IF session_user = current_user
       AND current_setting('role', true) = 'none'
       AND current_user = pg_catalog.pg_get_userbyid(
           (SELECT relowner FROM pg_catalog.pg_class WHERE oid = TG_RELID)
       ) THEN
        RETURN NEW;
    END IF;

    CASE TG_TABLE_NAME
        WHEN 'department' THEN right_suffix := 'department';
        WHEN 'job' THEN right_suffix := 'job';
        WHEN 'employee' THEN right_suffix := 'employee';
        WHEN 'jobhistory' THEN right_suffix := 'job_history';
        ELSE RAISE EXCEPTION 'Unsupported HR table.' USING ERRCODE='42501';
    END CASE;
    IF TG_OP='INSERT' THEN
        IF NOT app_private.has_right('add_'||right_suffix)
           OR (NEW.is_deleted AND NOT app_private.has_right('delete_'||right_suffix)) THEN
            RAISE EXCEPTION 'You do not have permission to add this record.' USING ERRCODE='42501';
        END IF;
    ELSE
        IF NEW.is_deleted IS DISTINCT FROM OLD.is_deleted
           AND NOT app_private.has_right('delete_'||right_suffix) THEN
            RAISE EXCEPTION 'You do not have permission to delete or restore this record.' USING ERRCODE='42501';
        END IF;
        IF (to_jsonb(NEW)-'is_deleted'-'stamp') IS DISTINCT FROM (to_jsonb(OLD)-'is_deleted'-'stamp')
           AND NOT app_private.has_right('edit_'||right_suffix) THEN
            RAISE EXCEPTION 'You do not have permission to edit this record.' USING ERRCODE='42501';
        END IF;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app_private.guard_hr_action() FROM PUBLIC, anon, authenticated, service_role;

-- Check the named column, not value equality: otherwise delete-only users can
-- guess birthdates by comparing successful no-op updates with rejected changes.
CREATE FUNCTION app_private.guard_employee_birthdate()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF NOT app_private.has_right('edit_employee') THEN
        RAISE EXCEPTION 'You do not have permission to edit this record.' USING ERRCODE='42501';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app_private.guard_employee_birthdate() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER employee_aa_birthdate_guard
    BEFORE UPDATE OF birthdate ON public.employee
    FOR EACH ROW EXECUTE FUNCTION app_private.guard_employee_birthdate();

-- RLS must not hide active children from a delete-only caller. This trigger is
-- the only elevated HR operation: no arguments, no row output, fixed queries.
CREATE FUNCTION app_private.check_hr_children()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE has_children boolean;
BEGIN
    IF NOT (NEW.is_deleted AND NOT OLD.is_deleted) THEN RETURN NEW; END IF;
    IF TG_TABLE_SCHEMA <> 'public' OR TG_TABLE_NAME NOT IN ('employee','department','job') THEN
        RAISE EXCEPTION 'Unsupported HR parent.' USING ERRCODE='42501';
    END IF;
    IF NOT app_private.has_right('delete_'||TG_TABLE_NAME) THEN
        RAISE EXCEPTION 'You do not have permission to delete this record.' USING ERRCODE='42501';
    END IF;
    CASE TG_TABLE_NAME
        WHEN 'employee' THEN
            SELECT EXISTS (SELECT 1 FROM public.jobhistory WHERE empno=OLD.empno AND NOT is_deleted)
                OR EXISTS (SELECT 1 FROM public.sales WHERE empno=OLD.empno AND NOT is_deleted)
            INTO has_children;
        WHEN 'department' THEN
            SELECT EXISTS (SELECT 1 FROM public.jobhistory WHERE deptcode=OLD.deptcode AND NOT is_deleted)
            INTO has_children;
        WHEN 'job' THEN
            SELECT EXISTS (SELECT 1 FROM public.jobhistory WHERE jobcode=OLD.jobcode AND NOT is_deleted)
            INTO has_children;
    END CASE;
    IF has_children THEN
        RAISE EXCEPTION 'Cannot delete % row: active related records still exist.',TG_TABLE_NAME;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app_private.check_hr_children() FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['department','job','employee','jobhistory'] LOOP
        -- Run authorization before the existing stamp and child triggers.
        EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON public.%I
            FOR EACH ROW EXECUTE FUNCTION app_private.guard_hr_action()',t||'_aa_hr_guard',t);
        IF t <> 'jobhistory' THEN
            EXECUTE format('DROP TRIGGER %I ON public.%I',t||'_bu_check',t);
            EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I
                FOR EACH ROW EXECUTE FUNCTION app_private.check_hr_children()',t||'_bu_check',t);
        END IF;
    END LOOP;
END $$;
