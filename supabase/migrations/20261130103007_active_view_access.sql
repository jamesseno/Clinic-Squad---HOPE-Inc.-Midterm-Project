-- Re-establish the S2 active-view security contract and explicit API access.
ALTER VIEW public.customer_active SET (security_invoker = true);
ALTER VIEW public.product_active SET (security_invoker = true);
ALTER VIEW public.pricehist_active SET (security_invoker = true);

REVOKE ALL ON TABLE public.customer_active, public.product_active, public.pricehist_active
    FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.customer_active, public.product_active, public.pricehist_active
    TO authenticated, service_role;
