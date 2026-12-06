-- Supabase projects can have different defaults for new public tables.
-- Registration and session lookups use the server-only service role.
GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT ON TABLE
    public.app_role,
    public.app_user,
    public.module,
    public.rights_catalog,
    public.role_permission,
    public.user_permission
TO service_role;
GRANT INSERT ON TABLE public.app_user TO service_role;
