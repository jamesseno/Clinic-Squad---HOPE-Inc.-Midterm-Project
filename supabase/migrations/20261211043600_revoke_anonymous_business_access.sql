BEGIN;

-- Application users authenticate before reading or changing business records.
REVOKE ALL ON TABLE public.app_user, public.user_permission, public.product, public.pricehist,
    public.customer, public.employee, public.jobhistory, public.job, public.department,
    public.sales, public.salesdetail, public.payment, public.audit_log, public.password_reset_token
FROM PUBLIC, anon;

COMMIT;
