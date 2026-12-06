BEGIN;

CREATE TEMP TABLE deletion_fixtures (
    id uuid PRIMARY KEY,
    role_code text NOT NULL,
    is_blocked boolean NOT NULL DEFAULT false
);

INSERT INTO deletion_fixtures VALUES
    ('dededed0-0000-4000-8000-000000000001', 'admin', false),
    ('dededed0-0000-4000-8000-000000000002', 'superadmin', false),
    ('dededed0-0000-4000-8000-000000000003', 'user', false),
    ('dededed0-0000-4000-8000-000000000004', 'admin', false),
    ('dededed0-0000-4000-8000-000000000005', 'user', false),
    ('dededed0-0000-4000-8000-000000000006', 'admin', true);

INSERT INTO auth.users (id, email)
SELECT id, id::text || '@example.test' FROM deletion_fixtures;
INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status, is_blocked)
SELECT f.id, f.id::text || '@example.test', 'Test', 'Account', r.role_id, 'active', f.is_blocked
FROM deletion_fixtures AS f
JOIN public.app_role AS r ON r.role_code = f.role_code;

INSERT INTO public.user_permission (user_id, right_id)
SELECT 'dededed0-0000-4000-8000-000000000003', min(right_id) FROM public.rights_catalog;

CREATE FUNCTION pg_temp.check_deletion(p_actor integer, p_target integer, p_expected text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    v_actor uuid := ('dededed0-0000-4000-8000-' || lpad(p_actor::text, 12, '0'))::uuid;
    v_target uuid := ('dededed0-0000-4000-8000-' || lpad(p_target::text, 12, '0'))::uuid;
    v_status text := '00000';
BEGIN
    PERFORM set_config('request.jwt.claims',
                       json_build_object('sub', v_actor, 'role', 'authenticated')::text, true);
    BEGIN
        PERFORM public.delete_managed_user(v_target);
    EXCEPTION WHEN OTHERS THEN
        v_status := SQLSTATE;
    END;
    IF v_status <> p_expected THEN
        RAISE EXCEPTION 'Delete from % to %: expected %, got %', p_actor, p_target, p_expected, v_status;
    END IF;
END;
$$;

SET LOCAL ROLE anon;
SELECT pg_temp.check_deletion(1, 3, '42501');
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_deletion(3, 5, '42501'); -- Standard User cannot delete.
SELECT pg_temp.check_deletion(6, 3, '42501'); -- Blocked Admin cannot delete.
SELECT pg_temp.check_deletion(1, 4, 'P0002'); -- Admin cannot delete an Admin.
SELECT pg_temp.check_deletion(1, 2, 'P0002'); -- Admin cannot delete a Superadmin.
SELECT pg_temp.check_deletion(2, 2, '23514'); -- Superadmin is protected.
SELECT pg_temp.check_deletion(1, 3, '00000'); -- Admin can delete a User.
SELECT pg_temp.check_deletion(1, 3, 'P0002'); -- A retry finds no account.
SELECT pg_temp.check_deletion(2, 5, '00000'); -- Superadmin can delete a User.
SELECT pg_temp.check_deletion(2, 4, '00000'); -- Superadmin can delete an Admin.
RESET ROLE;

DO $$
BEGIN
    IF (SELECT count(*) FROM auth.users WHERE id IN (SELECT id FROM deletion_fixtures)) <> 3
       OR (SELECT count(*) FROM public.app_user WHERE id IN (SELECT id FROM deletion_fixtures)) <> 3
       OR EXISTS (SELECT 1 FROM public.user_permission WHERE user_id = 'dededed0-0000-4000-8000-000000000003')
       OR (SELECT count(*) FROM public.audit_log
           WHERE table_name = 'app_user' AND action = 'DELETE'
             AND record_key IN (SELECT id::text FROM deletion_fixtures)) <> 3
       OR NOT EXISTS (SELECT 1 FROM public.audit_log
                      WHERE table_name = 'user_permission' AND action = 'ADD'
                        AND record_key LIKE 'dededed0-0000-4000-8000-000000000003|%') THEN
        RAISE EXCEPTION 'Expected Auth/profile/rights removal and retained audit history';
    END IF;
END;
$$;

ROLLBACK;
