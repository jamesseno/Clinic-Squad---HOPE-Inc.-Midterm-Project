-- Preserve audit rows for authenticated writes without granting clients
-- direct write access to the append-only audit table.

DO $$
BEGIN
    IF to_regprocedure('app_private.trg_audit_log()') IS NULL THEN
        IF to_regprocedure('public.trg_audit_log()') IS NULL THEN
            RAISE EXCEPTION 'Expected public.trg_audit_log() from the base migration.';
        END IF;

        EXECUTE 'ALTER FUNCTION public.trg_audit_log() SET SCHEMA app_private';
    ELSIF to_regprocedure('public.trg_audit_log()') IS NOT NULL THEN
        RAISE EXCEPTION 'Both public and app_private audit trigger functions exist; inspect before continuing.';
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.audit_user() RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog
AS $$
DECLARE
    v_actor  TEXT;
    v_uid    TEXT;
    v_email  TEXT;
    v_claims JSONB;
    v_role   TEXT;
BEGIN
    BEGIN
        v_claims := NULLIF(btrim(current_setting('request.jwt.claims', true)), '')::jsonb;
    EXCEPTION WHEN others THEN
        v_claims := NULL;
    END;

    IF v_claims IS NOT NULL THEN
        v_uid   := NULLIF(btrim(v_claims ->> 'sub'), '');
        v_email := NULLIF(btrim(v_claims ->> 'email'), '');
    END IF;

    IF v_uid IS NULL THEN
        v_uid := NULLIF(btrim(current_setting('request.jwt.claim.sub', true)), '');
    END IF;
    IF v_email IS NULL THEN
        v_email := NULLIF(btrim(current_setting('request.jwt.claim.email', true)), '');
    END IF;

    -- current_user is the function owner inside the privileged trigger;
    -- current_setting('role') retains the role that made the request.
    v_role := NULLIF(btrim(current_setting('role', true)), '');
    IF v_role = 'none' THEN
        v_role := NULL;
    END IF;
    IF v_role IS NULL THEN
        v_role := NULLIF(btrim(current_setting('request.jwt.claim.role', true)), '');
    END IF;
    IF v_role IS NULL AND v_claims IS NOT NULL THEN
        v_role := NULLIF(btrim(v_claims ->> 'role'), '');
    END IF;
    IF v_role IS NULL THEN
        v_role := current_user::text;
    END IF;

    IF v_role NOT IN ('anon', 'authenticated') THEN
        v_actor := NULLIF(btrim(current_setting('app.username', true)), '');
        IF v_actor IS NOT NULL THEN
            RETURN left(v_actor, 50);
        END IF;
    END IF;

    -- username is optional in legacy schemas; this repository's app_user
    -- table has no username column, so the JWT email is the normal display actor.
    IF v_uid IS NOT NULL AND to_regclass('public.app_user') IS NOT NULL THEN
        BEGIN
            EXECUTE 'SELECT username FROM public.app_user WHERE id = $1 LIMIT 1'
               INTO v_actor
               USING v_uid::uuid;
        EXCEPTION WHEN others THEN
            v_actor := NULL;
        END;
        IF v_actor IS NOT NULL THEN
            RETURN left(v_actor, 50);
        END IF;
    END IF;

    RETURN left(COALESCE(v_email, v_uid, session_user::text, 'unknown'), 50);
END;
$$;

COMMENT ON FUNCTION public.audit_user() IS
    'Audit display actor: trusted app.username override, optional legacy app_user.username, '
    'JWT email, JWT subject, then session_user; capped at 50 characters. '
    'The active request role is read from the role GUC for SECURITY DEFINER callers.';

CREATE OR REPLACE FUNCTION app_private.trg_audit_log() RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
    v_action TEXT;
    v_key    TEXT;
BEGIN
    SELECT string_agg(to_jsonb(NEW) ->> k, '|' ORDER BY ord)
      INTO v_key
      FROM unnest(TG_ARGV) WITH ORDINALITY AS t(k, ord);

    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.audit_log (table_name, action, record_key, old_values, new_values, action_by)
        VALUES (TG_TABLE_NAME, 'ADD', v_key, NULL, to_jsonb(NEW), public.audit_user());
    ELSE
        IF (to_jsonb(OLD) - 'stamp') = (to_jsonb(NEW) - 'stamp') THEN
            RETURN NULL;
        END IF;
        v_action := CASE
                      WHEN NOT OLD.is_deleted AND NEW.is_deleted THEN 'DELETE'
                      WHEN OLD.is_deleted AND NOT NEW.is_deleted THEN 'RESTORE'
                      ELSE 'EDIT'
                    END;
        INSERT INTO public.audit_log (table_name, action, record_key, old_values, new_values, action_by)
        VALUES (TG_TABLE_NAME, v_action, v_key, to_jsonb(OLD), to_jsonb(NEW), public.audit_user());
    END IF;
    RETURN NULL;
END;
$$;

COMMENT ON FUNCTION app_private.trg_audit_log() IS
    'Privileged row-audit trigger; application roles cannot write audit_log directly.';

REVOKE ALL ON FUNCTION app_private.trg_audit_log() FROM PUBLIC, anon, authenticated, service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
    ON TABLE public.audit_log
    FROM PUBLIC, anon, authenticated, service_role;
