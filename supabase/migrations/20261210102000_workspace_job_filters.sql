BEGIN;

ALTER TABLE public.audit_log ADD COLUMN job_code varchar(4);
GRANT SELECT (job_code) ON public.audit_log TO authenticated;
CREATE INDEX audit_log_job_code_idx ON public.audit_log (job_code, action_at DESC, audit_id DESC) WHERE job_code IS NOT NULL;

CREATE OR REPLACE FUNCTION app_private.workspace_audit_context()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
BEGIN
    NEW.actor_role := app_private.current_role_code();
    SELECT position.deptcode, position.jobcode INTO NEW.department_code, NEW.job_code FROM public.app_user u
    LEFT JOIN public.employee_current_position position ON position.empno = u.empno
    WHERE u.id = auth.uid();
    RETURN NEW;
END
$$;
CREATE OR REPLACE VIEW public.audit_log_superadmin
WITH (security_barrier = true, security_invoker = true) AS
SELECT a.audit_id, a.table_name, a.action, a.record_key, snapshots.old_values,
    snapshots.new_values, a.action_by, a.action_at, a.actor_role, a.department_code, a.job_code
FROM public.audit_log a
CROSS JOIN LATERAL app_private.redacted_audit_values(a.audit_id) snapshots
WHERE auth.uid() IS NOT NULL AND app_private.current_role_code() = 'superadmin';

CREATE OR REPLACE VIEW public.management_orders WITH (security_barrier=true) AS
SELECT s.transno, s.salesdate, s.custno, c.custname, s.empno, t.transaction_total,
    s.is_deleted AS archived, d.deptcode AS department_code, d.deptname AS department_name,
    concat_ws(' ',s.transno,s.custno,c.custname,s.empno) AS search_key,
    position.jobcode AS job_code, coalesce(j.jobdesc, position.jobcode) AS job_name
FROM public.sales s LEFT JOIN public.customer c USING (custno)
LEFT JOIN LATERAL (
    SELECT CASE
        WHEN count(*) FILTER (WHERE sd.quantity IS NULL OR price.unitprice IS NULL) > 0 THEN NULL
        ELSE coalesce(sum(sd.quantity * price.unitprice), 0)
    END AS transaction_total
    FROM public.salesdetail sd
    LEFT JOIN LATERAL (
        SELECT unitprice FROM public.pricehist
        WHERE prodcode=sd.prodcode AND NOT is_deleted AND effdate <= s.salesdate
        ORDER BY effdate DESC LIMIT 1
    ) price ON true
    WHERE sd.transno=s.transno AND NOT sd.is_deleted
) t ON NOT s.is_deleted
LEFT JOIN LATERAL (SELECT deptcode, jobcode FROM public.jobhistory
    WHERE empno=s.empno AND effdate <= s.salesdate AND NOT is_deleted
    ORDER BY effdate DESC,jobcode LIMIT 1) position ON true
LEFT JOIN public.department d ON d.deptcode=position.deptcode
LEFT JOIN public.job j ON j.jobcode=position.jobcode;

CREATE FUNCTION public.management_dashboard_metrics(p_department text, p_catalog boolean, p_sales boolean, p_job text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
    SELECT (CASE WHEN p_catalog THEN (
        SELECT jsonb_build_object('products',count(*),'stock',coalesce(sum(stock),0),
            'reorder',count(*) FILTER (WHERE tracks_stock AND stock <= reorder_level))
        FROM public.management_catalog WHERE NOT archived AND (p_department IS NULL OR department_code=p_department)
    ) ELSE '{}'::jsonb END)
    || (CASE WHEN p_sales THEN (
        SELECT jsonb_build_object('revenue',coalesce(sum(o.transaction_total),0),'orders',count(*),
            'openOrders',count(*) FILTER (WHERE transaction_total IS NOT NULL AND
                transaction_total > coalesce((SELECT sum(p.amount) FROM public.payment p WHERE p.transno=o.transno AND NOT p.is_deleted),0)))
        FROM public.management_orders o WHERE NOT archived
          AND (p_department IS NULL OR department_code=p_department)
          AND (p_job IS NULL OR job_code=p_job)
          AND salesdate >= date_trunc('month',(now() AT TIME ZONE 'Asia/Manila'))::date
          AND salesdate <= (now() AT TIME ZONE 'Asia/Manila')::date
    ) ELSE '{}'::jsonb END)
$$;
REVOKE ALL ON FUNCTION public.management_dashboard_metrics(text,boolean,boolean,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.management_dashboard_metrics(text,boolean,boolean,text) TO service_role;

-- Preserve the existing signature for deployments still using the previous API.
CREATE OR REPLACE FUNCTION public.management_dashboard_metrics(p_department text, p_catalog boolean, p_sales boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$ SELECT public.management_dashboard_metrics(p_department, p_catalog, p_sales, NULL::text) $$;

COMMIT;
