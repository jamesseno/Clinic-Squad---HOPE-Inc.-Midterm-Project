-- Lock referenced parents before making a child active. The parent-side
-- soft-delete check already holds a conflicting row lock while it counts.
CREATE OR REPLACE FUNCTION app_private.guard_active_child_parent()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
    v_parent_deleted boolean;
BEGIN
    IF NEW.is_deleted THEN
        RETURN NEW;
    END IF;

    CASE TG_TABLE_NAME
        WHEN 'jobhistory' THEN
            IF TG_OP = 'UPDATE' AND NOT OLD.is_deleted
               AND NEW.deptcode IS NOT DISTINCT FROM OLD.deptcode
               AND NEW.empno IS NOT DISTINCT FROM OLD.empno
               AND NEW.jobcode IS NOT DISTINCT FROM OLD.jobcode THEN
                RETURN NEW;
            END IF;

            SELECT is_deleted INTO v_parent_deleted
              FROM public.department WHERE deptcode = NEW.deptcode FOR KEY SHARE;
            IF FOUND AND v_parent_deleted THEN
                RAISE EXCEPTION 'Cannot write active % row: it references a soft-deleted parent.', TG_TABLE_NAME
                    USING ERRCODE = '23514';
            END IF;
            SELECT is_deleted INTO v_parent_deleted
              FROM public.employee WHERE empno = NEW.empno FOR KEY SHARE;
            IF FOUND AND v_parent_deleted THEN
                RAISE EXCEPTION 'Cannot write active % row: it references a soft-deleted parent.', TG_TABLE_NAME
                    USING ERRCODE = '23514';
            END IF;
            SELECT is_deleted INTO v_parent_deleted
              FROM public.job WHERE jobcode = NEW.jobcode FOR KEY SHARE;
            IF FOUND AND v_parent_deleted THEN
                RAISE EXCEPTION 'Cannot write active % row: it references a soft-deleted parent.', TG_TABLE_NAME
                    USING ERRCODE = '23514';
            END IF;

        WHEN 'sales' THEN
            IF TG_OP = 'UPDATE' AND NOT OLD.is_deleted
               AND NEW.custno IS NOT DISTINCT FROM OLD.custno
               AND NEW.empno IS NOT DISTINCT FROM OLD.empno THEN
                RETURN NEW;
            END IF;

            SELECT is_deleted INTO v_parent_deleted
              FROM public.customer WHERE custno = NEW.custno FOR KEY SHARE;
            IF FOUND AND v_parent_deleted THEN
                RAISE EXCEPTION 'Cannot write active % row: it references a soft-deleted parent.', TG_TABLE_NAME
                    USING ERRCODE = '23514';
            END IF;
            SELECT is_deleted INTO v_parent_deleted
              FROM public.employee WHERE empno = NEW.empno FOR KEY SHARE;
            IF FOUND AND v_parent_deleted THEN
                RAISE EXCEPTION 'Cannot write active % row: it references a soft-deleted parent.', TG_TABLE_NAME
                    USING ERRCODE = '23514';
            END IF;

        WHEN 'salesdetail' THEN
            IF TG_OP = 'UPDATE' AND NOT OLD.is_deleted
               AND NEW.transno IS NOT DISTINCT FROM OLD.transno
               AND NEW.prodcode IS NOT DISTINCT FROM OLD.prodcode THEN
                RETURN NEW;
            END IF;

            SELECT is_deleted INTO v_parent_deleted
              FROM public.product WHERE prodcode = NEW.prodcode FOR KEY SHARE;
            IF FOUND AND v_parent_deleted THEN
                RAISE EXCEPTION 'Cannot write active % row: it references a soft-deleted parent.', TG_TABLE_NAME
                    USING ERRCODE = '23514';
            END IF;
            SELECT is_deleted INTO v_parent_deleted
              FROM public.sales WHERE transno = NEW.transno FOR KEY SHARE;
            IF FOUND AND v_parent_deleted THEN
                RAISE EXCEPTION 'Cannot write active % row: it references a soft-deleted parent.', TG_TABLE_NAME
                    USING ERRCODE = '23514';
            END IF;

        WHEN 'payment' THEN
            IF TG_OP = 'UPDATE' AND NOT OLD.is_deleted
               AND NEW.transno IS NOT DISTINCT FROM OLD.transno THEN
                RETURN NEW;
            END IF;

            SELECT is_deleted INTO v_parent_deleted
              FROM public.sales WHERE transno = NEW.transno FOR KEY SHARE;
            IF FOUND AND v_parent_deleted THEN
                RAISE EXCEPTION 'Cannot write active % row: it references a soft-deleted parent.', TG_TABLE_NAME
                    USING ERRCODE = '23514';
            END IF;

        WHEN 'pricehist' THEN
            IF TG_OP = 'UPDATE' AND NOT OLD.is_deleted
               AND NEW.prodcode IS NOT DISTINCT FROM OLD.prodcode THEN
                RETURN NEW;
            END IF;

            SELECT is_deleted INTO v_parent_deleted
              FROM public.product WHERE prodcode = NEW.prodcode FOR KEY SHARE;
            IF FOUND AND v_parent_deleted THEN
                RAISE EXCEPTION 'Cannot write active % row: it references a soft-deleted parent.', TG_TABLE_NAME
                    USING ERRCODE = '23514';
            END IF;
    END CASE;

    RETURN NEW;
END;
$$;

COMMENT ON FUNCTION app_private.guard_active_child_parent() IS
    'Locks referenced rows so active child writes serialize with parent soft deletes.';

REVOKE ALL ON FUNCTION app_private.guard_active_child_parent()
    FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.guard_parent_soft_delete_isolation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
    v_isolation text;
BEGIN
    IF NEW.is_deleted AND NOT OLD.is_deleted THEN
        v_isolation := current_setting('transaction_isolation');
        IF v_isolation <> 'read committed' THEN
            RAISE EXCEPTION
                'Parent soft-delete for % requires READ COMMITTED isolation; current isolation is %.',
                TG_TABLE_NAME, v_isolation
                USING ERRCODE = '0A000';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

COMMENT ON FUNCTION app_private.guard_parent_soft_delete_isolation() IS
    'Rejects parent soft-deletes outside READ COMMITTED because older snapshots can miss a committed child write.';

REVOKE ALL ON FUNCTION app_private.guard_parent_soft_delete_isolation()
    FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE
    v_table text;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['jobhistory', 'sales', 'salesdetail', 'payment'] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I',
                       v_table || '_biu_parent_check', v_table);
        EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON public.%I
                        FOR EACH ROW EXECUTE FUNCTION app_private.guard_active_child_parent()',
                       v_table || '_biu_parent_check', v_table);
    END LOOP;

    -- This guard must sort after pricehist_business_right_guard so an
    -- unauthorized insert gets the authorization error before parent state is checked.
    DROP TRIGGER IF EXISTS pricehist_biu_parent_check ON public.pricehist;
    DROP TRIGGER IF EXISTS pricehist_z_parent_integrity_check ON public.pricehist;
    CREATE TRIGGER pricehist_z_parent_integrity_check
        BEFORE INSERT OR UPDATE ON public.pricehist
        FOR EACH ROW EXECUTE FUNCTION app_private.guard_active_child_parent();

    FOREACH v_table IN ARRAY ARRAY['employee', 'department', 'job', 'customer', 'sales', 'product'] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I',
                       v_table || '_zz_parent_delete_isolation_guard', v_table);
        EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I
                        FOR EACH ROW EXECUTE FUNCTION app_private.guard_parent_soft_delete_isolation()',
                       v_table || '_zz_parent_delete_isolation_guard', v_table);
    END LOOP;
END;
$$;
