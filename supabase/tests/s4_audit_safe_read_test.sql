-- Audit read isolation and redaction contract. Run after DBA06 audit-trigger hardening.
-- Local fixture only; the entire test rolls back and never changes hosted data.
BEGIN;

DROP TABLE IF EXISTS pg_temp._s4_audit_results;
CREATE TEMP TABLE pg_temp._s4_audit_results (
    id integer PRIMARY KEY,
    test_name text NOT NULL,
    ok boolean NOT NULL,
    detail text NOT NULL
);

CREATE OR REPLACE FUNCTION pg_temp.check_audit(
    p_id integer,
    p_name text,
    p_ok boolean,
    p_detail text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_temp, pg_catalog
AS $$
BEGIN
    INSERT INTO _s4_audit_results (id, test_name, ok, detail)
    VALUES (p_id, p_name, p_ok, p_detail)
    ON CONFLICT (id) DO UPDATE
    SET test_name = EXCLUDED.test_name,
        ok = EXCLUDED.ok,
        detail = EXCLUDED.detail;
END
$$;

INSERT INTO auth.users (id, email) VALUES
    ('eeeeeeee-0000-4000-8000-000000000041', 's4-audit-user@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000042', 's4-audit-superadmin-no-right@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000043', 's4-audit-superadmin@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000044', 's4-audit-pending@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000045', 's4-audit-blocked@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000046', 's4-audit-admin@hope.example')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_user (
    id, email, first_name, last_name, role_id, account_status, is_blocked
)
SELECT v.id, v.email, 'Sprint', v.last_name, r.role_id, v.account_status, v.is_blocked
FROM (
    VALUES
      ('eeeeeeee-0000-4000-8000-000000000041'::uuid, 's4-audit-user@hope.example', 'User', 'active', false),
      ('eeeeeeee-0000-4000-8000-000000000042'::uuid, 's4-audit-superadmin-no-right@hope.example', 'NoRight', 'active', false),
      ('eeeeeeee-0000-4000-8000-000000000043'::uuid, 's4-audit-superadmin@hope.example', 'Superadmin', 'active', false),
      ('eeeeeeee-0000-4000-8000-000000000044'::uuid, 's4-audit-pending@hope.example', 'Pending', 'pending', false),
      ('eeeeeeee-0000-4000-8000-000000000045'::uuid, 's4-audit-blocked@hope.example', 'Blocked', 'active', true),
      ('eeeeeeee-0000-4000-8000-000000000046'::uuid, 's4-audit-admin@hope.example', 'Admin', 'active', false)
) AS v(id, email, last_name, account_status, is_blocked)
JOIN public.app_role AS r
  ON r.role_code = CASE
       WHEN v.last_name = 'User' THEN 'user'
       WHEN v.last_name = 'Admin' THEN 'admin'
       ELSE 'superadmin'
     END
ON CONFLICT (id) DO UPDATE
SET role_id = EXCLUDED.role_id,
    account_status = EXCLUDED.account_status,
    is_blocked = EXCLUDED.is_blocked;

SELECT pg_temp.check_audit(
    1,
    'The active Superadmin role is provisioned with the View Audit Log right',
    EXISTS (
        SELECT 1
        FROM public.app_role AS role
        JOIN public.role_permission AS permission USING (role_id)
        JOIN public.rights_catalog AS rc ON rc.right_id = permission.right_id
        JOIN public.module AS module ON module.module_id = rc.module_id
        WHERE role.role_code = 'superadmin'
          AND module.module_code = 'sales'
          AND rc.right_code = 'view_audit_log'
          AND rc.is_active
    )
    AND NOT EXISTS (
        SELECT 1
        FROM public.app_role AS role
        JOIN public.role_permission AS permission USING (role_id)
        JOIN public.rights_catalog AS rc ON rc.right_id = permission.right_id
        WHERE role.role_code = 'admin'
          AND rc.right_code = 'view_audit_log'
    ),
    'The audit read capability is active for Superadmin and absent from Admin.'
);

-- Give one active Superadmin a user-specific grant, then exercise a Superadmin
-- with no right and pending/blocked Superadmins that must remain ineligible.
DELETE FROM public.role_permission AS permission
USING public.app_role AS role, public.rights_catalog AS rc
WHERE permission.role_id = role.role_id
  AND permission.right_id = rc.right_id
  AND role.role_code IN ('superadmin', 'admin')
  AND rc.right_code = 'view_audit_log';

INSERT INTO public.user_permission (user_id, right_id, is_deleted)
SELECT fixture.id, rc.right_id, false
FROM (VALUES
    ('eeeeeeee-0000-4000-8000-000000000043'::uuid),
    ('eeeeeeee-0000-4000-8000-000000000044'::uuid),
    ('eeeeeeee-0000-4000-8000-000000000045'::uuid),
    ('eeeeeeee-0000-4000-8000-000000000046'::uuid)
) AS fixture(id)
JOIN public.rights_catalog AS rc ON rc.right_code = 'view_audit_log'
ON CONFLICT (user_id, right_id) DO UPDATE
SET is_deleted = false,
    deleted_at = NULL;

INSERT INTO public.audit_log (
    table_name, action, record_key, old_values, new_values, action_by, action_at
)
VALUES (
    'customer', 'EDIT', 'S4-228-REGRESSION',
    '{"safe":"old-a","PasswordHash":"old-secret","nested":{"access-token":"old-token","keep":"old-b"},"items":[{"api_key":"old-key","keep":"old-c"}]}'::jsonb,
    '{"safe":"new-a","service_role_key":"new-secret","nested":{"refresh_token":"new-token","keep":"new-b"}}'::jsonb,
    's4-audit-actor@hope.example', '2099-11-30 11:00:00+00'::timestamptz
);

SELECT pg_temp.check_audit(
    2,
    'RLS is enabled on audit_log',
    EXISTS (
        SELECT 1 FROM pg_catalog.pg_class
        WHERE oid = 'public.audit_log'::regclass
          AND relrowsecurity
          AND NOT relforcerowsecurity
    ),
    'Authenticated reads must be filtered by the audit_log row policy.'
);

SELECT pg_temp.check_audit(
    3,
    'Authenticated users cannot select raw JSON snapshots',
    NOT has_column_privilege('authenticated', 'public.audit_log', 'old_values', 'SELECT')
    AND NOT has_column_privilege('authenticated', 'public.audit_log', 'new_values', 'SELECT'),
    'Snapshot columns are returned only after redaction.'
);

SET LOCAL request.jwt.claims =
  '{"sub":"eeeeeeee-0000-4000-8000-000000000041","email":"s4-audit-user@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_audit(
    4,
    'Regular User cannot read a seeded base-table row or the view',
    (SELECT count(*) FROM public.audit_log WHERE record_key = 'S4-228-REGRESSION') = 0
    AND (SELECT count(*) FROM public.audit_log_superadmin WHERE record_key = 'S4-228-REGRESSION') = 0,
    'This assertion is non-vacuous because the fixture row is inserted above.'
);
RESET ROLE;

SET LOCAL request.jwt.claims =
  '{"sub":"eeeeeeee-0000-4000-8000-000000000042","email":"s4-audit-superadmin-no-right@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_audit(
    5,
    'Active Superadmin without view_audit_log cannot read audit metadata or snapshots',
    app_private.current_role_code() = 'superadmin'
    AND NOT app_private.has_right('view_audit_log')
    AND (SELECT count(*) FROM public.audit_log WHERE record_key = 'S4-228-REGRESSION') = 0
    AND (SELECT count(*) FROM public.audit_log_superadmin WHERE record_key = 'S4-228-REGRESSION') = 0
    AND (SELECT count(*) FROM app_private.redacted_audit_values(
        (SELECT audit_id FROM public.audit_log WHERE record_key = 'S4-228-REGRESSION')
    )) = 0,
    'Superadmin role alone is insufficient without the explicit audit-read right.'
);
RESET ROLE;

SET LOCAL request.jwt.claims =
  '{"sub":"eeeeeeee-0000-4000-8000-000000000046","email":"s4-audit-admin@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_audit(
    6,
    'Admin with a user-specific view right is still denied',
    app_private.current_role_code() = 'admin'
    AND app_private.has_right('view_audit_log')
    AND (SELECT count(*) FROM public.audit_log WHERE record_key = 'S4-228-REGRESSION') = 0
    AND (SELECT count(*) FROM public.audit_log_superadmin WHERE record_key = 'S4-228-REGRESSION') = 0,
    'Only an active Superadmin can read audit rows, even when another role has a user grant.'
);
RESET ROLE;

SET LOCAL request.jwt.claims =
  '{"sub":"eeeeeeee-0000-4000-8000-000000000044","email":"s4-audit-pending@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_audit(
    7,
    'Pending Superadmin cannot read audit rows despite a user-specific right grant',
    app_private.current_role_code() IS NULL
    AND NOT app_private.has_right('view_audit_log')
    AND (SELECT count(*) FROM public.audit_log WHERE record_key = 'S4-228-REGRESSION') = 0
    AND (SELECT count(*) FROM public.audit_log_superadmin WHERE record_key = 'S4-228-REGRESSION') = 0,
    'Pending app_user profiles do not receive read authority.'
);
RESET ROLE;

SET LOCAL request.jwt.claims =
  '{"sub":"eeeeeeee-0000-4000-8000-000000000045","email":"s4-audit-blocked@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_audit(
    8,
    'Blocked Superadmin cannot read audit rows despite a user-specific right grant',
    app_private.current_role_code() IS NULL
    AND NOT app_private.has_right('view_audit_log')
    AND (SELECT count(*) FROM public.audit_log WHERE record_key = 'S4-228-REGRESSION') = 0
    AND (SELECT count(*) FROM public.audit_log_superadmin WHERE record_key = 'S4-228-REGRESSION') = 0,
    'Blocked app_user profiles do not receive read authority.'
);
RESET ROLE;

SET LOCAL request.jwt.claims =
  '{"sub":"eeeeeeee-0000-4000-8000-000000000043","email":"s4-audit-superadmin@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_audit(
    9,
    'Authorized Superadmin sees safe metadata and recursively redacted snapshots',
    app_private.current_role_code() = 'superadmin'
    AND app_private.has_right('view_audit_log')
    AND has_column_privilege('authenticated', 'public.audit_log', 'audit_id', 'SELECT')
    AND NOT has_column_privilege('authenticated', 'public.audit_log', 'old_values', 'SELECT')
    AND EXISTS (
        SELECT 1
        FROM public.audit_log_superadmin AS al
        WHERE al.record_key = 'S4-228-REGRESSION'
          AND al.table_name = 'customer'
          AND al.action = 'EDIT'
          AND al.action_by = 's4-audit-actor@hope.example'
          AND al.action_at = '2099-11-30 11:00:00+00'::timestamptz
          AND al.old_values ->> 'safe' = 'old-a'
          AND NOT (al.old_values ? 'PasswordHash')
          AND al.old_values #> '{nested,access-token}' IS NULL
          AND al.old_values #>> '{nested,keep}' = 'old-b'
          AND al.old_values #> '{items,0,api_key}' IS NULL
          AND al.old_values #>> '{items,0,keep}' = 'old-c'
          AND al.new_values ->> 'safe' = 'new-a'
          AND NOT (al.new_values ? 'service_role_key')
          AND al.new_values #> '{nested,refresh_token}' IS NULL
          AND al.new_values #>> '{nested,keep}' = 'new-b'
    )
    AND (SELECT count(*) FROM app_private.redacted_audit_values(
        (SELECT audit_id FROM public.audit_log WHERE record_key = 'S4-228-REGRESSION')
    )) = 1,
    'The API-facing view returns only filtered, recursively redacted data.'
);

DO $$
DECLARE
    v_denied boolean := false;
BEGIN
    BEGIN
        PERFORM old_values FROM public.audit_log WHERE record_key = 'S4-228-REGRESSION';
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    PERFORM pg_temp.check_audit(
        10,
        'Authorized Superadmin cannot select raw snapshots from the base table',
        v_denied,
        'The view/helper is the only path to audit JSON.'
    );
END
$$;
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT pg_temp.check_audit(
    11,
    'Service role has no direct audit read grant',
    NOT has_column_privilege('service_role', 'public.audit_log', 'audit_id', 'SELECT')
    AND NOT has_table_privilege('service_role', 'public.audit_log_superadmin', 'SELECT'),
    'The application uses the authenticated session for audit reads.'
);
RESET ROLE;

SELECT id, test_name, ok, detail
FROM pg_temp._s4_audit_results
ORDER BY id;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_temp._s4_audit_results WHERE NOT ok) THEN
        RAISE EXCEPTION 'Audit read-contract regression test failed.';
    END IF;
END
$$;

ROLLBACK;
