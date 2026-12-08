BEGIN;

CREATE TABLE public.workspace_branding (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    company_name text NOT NULL DEFAULT 'Hope, Inc.'
        CHECK (char_length(btrim(company_name)) BETWEEN 1 AND 80),
    logo text CHECK (
        char_length(logo) <= 136559
        AND logo ~ '^data:image/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$'
    )
);

ALTER TABLE public.workspace_branding ENABLE ROW LEVEL SECURITY;

INSERT INTO public.workspace_branding (singleton) VALUES (true);

REVOKE ALL ON public.workspace_branding FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.workspace_branding TO authenticated;
GRANT UPDATE (company_name, logo) ON public.workspace_branding TO authenticated;

CREATE POLICY workspace_branding_read ON public.workspace_branding
FOR SELECT TO authenticated USING ((SELECT app_private.current_role_code()) IS NOT NULL);

CREATE POLICY workspace_branding_update ON public.workspace_branding
FOR UPDATE TO authenticated
USING ((SELECT app_private.current_role_code()) = 'superadmin')
WITH CHECK ((SELECT app_private.current_role_code()) = 'superadmin');

COMMIT;
