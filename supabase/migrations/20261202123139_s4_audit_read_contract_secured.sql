-- Apply after S4-DBA-06 audit-trigger hardening; do not change the write path here.

DO $$
DECLARE
    v_audit_function regprocedure := pg_catalog.to_regprocedure('app_private.trg_audit_log()');
BEGIN
    IF pg_catalog.to_regclass('public.audit_log') IS NULL
       OR pg_catalog.to_regprocedure('app_private.current_role_code()') IS NULL
       OR pg_catalog.to_regprocedure('app_private.has_right(text)') IS NULL
       OR pg_catalog.to_regprocedure('auth.uid()') IS NULL
       OR v_audit_function IS NULL THEN
        RAISE EXCEPTION 'Apply the audit foundation and S4-DBA-06 trigger hardening before this read contract.'
            USING ERRCODE = '55000';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc AS audit_function
        JOIN pg_catalog.pg_roles AS audit_owner ON audit_owner.oid = audit_function.proowner
        WHERE audit_function.oid = v_audit_function::oid
          AND audit_function.prosecdef
          AND audit_function.proconfig @> ARRAY['search_path=pg_catalog']
          AND (audit_owner.rolsuper OR audit_owner.rolbypassrls)
          AND pg_catalog.has_table_privilege(audit_function.proowner, 'public.audit_log', 'INSERT')
    ) OR NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc AS actor_function
        WHERE actor_function.oid = 'public.audit_user()'::regprocedure
          AND actor_function.proconfig @> ARRAY['search_path=pg_catalog']
    ) THEN
        RAISE EXCEPTION 'The hardened audit write path is required before enabling audit_log RLS.'
            USING ERRCODE = '55000';
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.redact_audit_values(p_values jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
    SELECT CASE pg_catalog.jsonb_typeof(p_values)
        WHEN 'object' THEN COALESCE(
            (
                SELECT pg_catalog.jsonb_object_agg(
                    entry.key,
                    app_private.redact_audit_values(entry.value)
                )
                FROM pg_catalog.jsonb_each(p_values) AS entry(key, value)
                WHERE pg_catalog.regexp_replace(
                    pg_catalog.lower(entry.key), '[^a-z0-9]', '', 'g'
                ) !~ '(password|passwd|token|secret|credential|authorization|servicerolekey|servicekey|privatekey|accesskey|apikey|jwt|bearer|cookie|sessionid)'
            ),
            '{}'::jsonb
        )
        WHEN 'array' THEN COALESCE(
            (
                SELECT pg_catalog.jsonb_agg(
                    app_private.redact_audit_values(entry.value)
                    ORDER BY entry.ordinality
                )
                FROM pg_catalog.jsonb_array_elements(p_values)
                    WITH ORDINALITY AS entry(value, ordinality)
            ),
            '[]'::jsonb
        )
        ELSE p_values
    END
$$;

REVOKE ALL ON FUNCTION app_private.redact_audit_values(jsonb)
    FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.redacted_audit_values(p_audit_id bigint)
RETURNS TABLE (old_values jsonb, new_values jsonb)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF (SELECT auth.uid()) IS NULL
       OR (SELECT app_private.current_role_code()) IS DISTINCT FROM 'superadmin' THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT app_private.redact_audit_values(audit.old_values),
           app_private.redact_audit_values(audit.new_values)
    FROM public.audit_log AS audit
    WHERE audit.audit_id = p_audit_id;
END
$$;

REVOKE ALL ON FUNCTION app_private.redacted_audit_values(bigint)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.redacted_audit_values(bigint)
    TO authenticated;

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_log_superadmin_read ON public.audit_log;
CREATE POLICY audit_log_superadmin_read
    ON public.audit_log
    FOR SELECT
    TO authenticated
    USING (
        (SELECT auth.uid()) IS NOT NULL
        AND (SELECT app_private.current_role_code()) = 'superadmin'
    );

REVOKE ALL PRIVILEGES ON TABLE public.audit_log
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE SELECT (
    audit_id, table_name, action, record_key, old_values, new_values, action_by, action_at
) ON TABLE public.audit_log
    FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT (
    audit_id, table_name, action, record_key, action_by, action_at
) ON TABLE public.audit_log TO authenticated;

CREATE OR REPLACE VIEW public.audit_log_superadmin
    WITH (security_barrier = true, security_invoker = true)
AS
SELECT
    audit.audit_id,
    audit.table_name,
    audit.action,
    audit.record_key,
    snapshots.old_values,
    snapshots.new_values,
    audit.action_by,
    audit.action_at
FROM public.audit_log AS audit
CROSS JOIN LATERAL app_private.redacted_audit_values(audit.audit_id) AS snapshots
WHERE (SELECT auth.uid()) IS NOT NULL
  AND (SELECT app_private.current_role_code()) = 'superadmin';

REVOKE ALL ON public.audit_log_superadmin
    FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.audit_log_superadmin TO authenticated;
