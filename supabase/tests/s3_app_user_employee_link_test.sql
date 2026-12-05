-- Issue #86. Run as database owner after migrations + seed; fixtures roll back.
BEGIN;

CREATE FUNCTION pg_temp.expect(p_name text, p_sql text, p_want text, p_error text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE actual text; error_code text;
BEGIN
    BEGIN
        IF ltrim(p_sql) ~* '^(SELECT|WITH)' THEN
            EXECUTE p_sql INTO actual;
        ELSE
            EXECUTE p_sql;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS error_code = RETURNED_SQLSTATE;
    END;
    IF error_code IS DISTINCT FROM p_error
       OR (p_error IS NULL AND actual IS DISTINCT FROM p_want) THEN
        RAISE EXCEPTION '%: expected value % / error %, got value % / error %',
            p_name, p_want, p_error, actual, error_code;
    END IF;
    RAISE NOTICE 'PASS: %', p_name;
END $$;

-- Fail on the clean #267 base for the missing contract, before fixture mutation.
SELECT pg_temp.expect('nullable VARCHAR(5) employee link exists',
 $$SELECT count(*)::text FROM information_schema.columns WHERE table_schema='public'
 AND table_name='app_user' AND column_name='empno' AND is_nullable='YES'
 AND data_type='character varying' AND character_maximum_length=5$$,'1');
SELECT pg_temp.expect('employee link has a valid nonunique lookup index',
 $$SELECT count(*)::text FROM pg_index WHERE indexrelid='public.app_user_empno_idx'::regclass
 AND indrelid='public.app_user'::regclass AND indisvalid AND NOT indisunique
 AND indnkeyatts=1 AND indkey[0]=(SELECT attnum FROM pg_attribute
 WHERE attrelid='public.app_user'::regclass AND attname='empno')$$,'1');
SELECT pg_temp.expect('link guard is invoker with fixed search path and no client execution',
 $$SELECT (NOT prosecdef AND proconfig=ARRAY['search_path=""']
 AND NOT has_function_privilege('anon',oid,'EXECUTE')
 AND NOT has_function_privilege('authenticated',oid,'EXECUTE')
 AND NOT has_function_privilege('service_role',oid,'EXECUTE'))::text
 FROM pg_proc WHERE oid='app_private.guard_app_user_employee_link()'::regprocedure$$,'true');

INSERT INTO auth.users(id,email)
SELECT ('eeeeeeee-0086-4000-8000-'||lpad(n::text,12,'0'))::uuid,
       'employee-link-'||n||'@hope.example' FROM generate_series(1,7) n;
INSERT INTO public.app_user(id,email,first_name,last_name,role_id,account_status,is_blocked)
SELECT a.id,a.email,'Link','Test',r.role_id,v.status,v.blocked
FROM (VALUES (1,'admin','active',false),(2,'superadmin','active',false),
 (3,'user','active',false),(5,'admin','active',true),(6,'admin','pending',false))
 AS v(n,role_code,status,blocked)
JOIN auth.users a ON a.id=('eeeeeeee-0086-4000-8000-'||lpad(v.n::text,12,'0'))::uuid
JOIN public.app_role r ON r.role_code=v.role_code;
SET LOCAL request.jwt.claims = '{"sub":"eeeeeeee-0086-4000-8000-000000000002","role":"authenticated"}';
INSERT INTO public.employee(empno,lastname) VALUES ('Z0086','Link test');
CREATE TEMP TABLE original_role_permissions AS TABLE public.role_permission;

CREATE FUNCTION pg_temp.actor(n integer) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    RESET ROLE;
    PERFORM set_config('request.jwt.claims',jsonb_build_object(
      'sub','eeeeeeee-0086-4000-8000-'||lpad(n::text,12,'0'),'role','authenticated')::text,true);
    SET LOCAL ROLE authenticated;
END $$;

SELECT pg_temp.expect('existing profiles remain unlinked',
 $$SELECT count(*)::text FROM public.app_user WHERE empno IS NOT NULL$$,'0');
-- Service-role registration has no JWT subject and omits empno.
SELECT set_config('request.jwt.claims','{}',true);
SET LOCAL ROLE service_role;
INSERT INTO public.app_user(id,email,first_name,last_name,role_id)
SELECT 'eeeeeeee-0086-4000-8000-000000000007','employee-link-7@hope.example',
'Service','Registration',role_id FROM public.app_role WHERE role_code='user';
SELECT pg_temp.expect('service registration keeps NULL link and pending status',
 $$SELECT (empno IS NULL AND account_status='pending')::text FROM public.app_user
 WHERE id='eeeeeeee-0086-4000-8000-000000000007'$$,'true');
SELECT pg_temp.expect('service without manager subject cannot assign identity',
 $$UPDATE public.app_user SET empno='Z0086' WHERE id='eeeeeeee-0086-4000-8000-000000000007'$$,NULL,'42501');

SELECT pg_temp.actor(4);
SELECT pg_temp.expect('pending User cannot self-assign during insert',
 $$INSERT INTO public.app_user(id,email,first_name,last_name,role_id,empno)
 SELECT 'eeeeeeee-0086-4000-8000-000000000004','employee-link-4@hope.example',
 'Pending','Test',role_id,'Z0086' FROM public.app_role WHERE role_code='user'$$,NULL,'42501');
INSERT INTO public.app_user(id,email,first_name,last_name,role_id)
SELECT 'eeeeeeee-0086-4000-8000-000000000004','employee-link-4@hope.example',
 'Pending','Test',role_id FROM public.app_role WHERE role_code='user';
SELECT pg_temp.expect('pending User can still create and read unlinked profile',
 $$SELECT (empno IS NULL AND account_status='pending')::text FROM public.app_user
 WHERE id=auth.uid()$$,'true');

SELECT pg_temp.actor(1);
SELECT pg_temp.expect('active Admin can link managed User without HR rights',
 $$WITH changed AS (UPDATE public.app_user SET empno='Z0086'
 WHERE id='eeeeeeee-0086-4000-8000-000000000003' RETURNING empno)
 SELECT empno FROM changed$$,'Z0086');
SELECT pg_temp.expect('invalid employee rejected by FK',
 $$UPDATE public.app_user SET empno='Z9999'
 WHERE id='eeeeeeee-0086-4000-8000-000000000003'$$,NULL,'23503');
SELECT pg_temp.expect('Admin cannot link another Admin outside RLS scope',
 $$WITH changed AS (UPDATE public.app_user SET empno='Z0086'
 WHERE id='eeeeeeee-0086-4000-8000-000000000005' RETURNING 1)
 SELECT count(*)::text FROM changed$$,'0');
SELECT pg_temp.actor(2);
SELECT pg_temp.expect('Superadmin can link another account to same employee',
 $$WITH changed AS (UPDATE public.app_user SET empno='Z0086'
 WHERE id='eeeeeeee-0086-4000-8000-000000000004' RETURNING empno)
 SELECT empno FROM changed$$,'Z0086');

SELECT pg_temp.actor(3);
SELECT pg_temp.expect('linked User reads own identity metadata',
 $$SELECT empno FROM public.app_user WHERE id=auth.uid()$$,'Z0086');
SELECT pg_temp.expect('User cannot reassign their link through UPDATE',
 $$WITH changed AS (UPDATE public.app_user SET empno='00001' WHERE id=auth.uid() RETURNING 1)
 SELECT count(*)::text FROM changed$$,'0');
SELECT pg_temp.expect('User cannot unlink themselves through UPDATE',
 $$WITH changed AS (UPDATE public.app_user SET empno=NULL WHERE id=auth.uid() RETURNING 1)
 SELECT count(*)::text FROM changed$$,'0');
SELECT pg_temp.expect('link grants no employee visibility',
 'SELECT count(empno)::text FROM public.employee','0');
SELECT pg_temp.expect('link grants no Job History visibility',
 'SELECT count(empno)::text FROM public.jobhistory','0');
SELECT pg_temp.expect('link grants no salary read',
 'SELECT salary FROM public.jobhistory LIMIT 1',NULL,'42501');
SELECT pg_temp.expect('link grants no salary filtering',
 'SELECT empno FROM public.jobhistory WHERE salary=12345',NULL,'42501');
SELECT pg_temp.expect('link adds no user permissions',
 'SELECT count(*)::text FROM public.user_permission WHERE user_id=auth.uid()','0');

SELECT pg_temp.actor(5);
SELECT pg_temp.expect('blocked Admin cannot unlink managed account',
 $$WITH changed AS (UPDATE public.app_user SET empno=NULL
 WHERE id='eeeeeeee-0086-4000-8000-000000000003' RETURNING 1)
 SELECT count(*)::text FROM changed$$,'0');
SELECT pg_temp.actor(6);
SELECT pg_temp.expect('pending Admin cannot link managed account',
 $$WITH changed AS (UPDATE public.app_user SET empno='00001'
 WHERE id='eeeeeeee-0086-4000-8000-000000000003' RETURNING 1)
 SELECT count(*)::text FROM changed$$,'0');
SELECT pg_temp.actor(1);
SELECT pg_temp.expect('Admin can unlink managed account',
 $$WITH changed AS (UPDATE public.app_user SET empno=NULL
 WHERE id='eeeeeeee-0086-4000-8000-000000000003' RETURNING empno)
 SELECT (empno IS NULL)::text FROM changed$$,'true');
UPDATE public.app_user SET empno='Z0086' WHERE id='eeeeeeee-0086-4000-8000-000000000003';
RESET ROLE;
SELECT pg_temp.expect('role permissions unchanged',
 $$SELECT NOT EXISTS((TABLE public.role_permission EXCEPT TABLE original_role_permissions)
 UNION ALL (TABLE original_role_permissions EXCEPT TABLE public.role_permission))$$,'true');
SELECT pg_temp.expect('all fixtures retain zero per-user permission grants',
 $$SELECT count(*)::text FROM public.user_permission WHERE user_id::text LIKE 'eeeeeeee-0086-%'$$,'0');
-- Hard deletion is intentionally unreachable; check the FK action structurally
-- while exercising the existing delete guard without disabling it.
SELECT pg_temp.expect('FK references employee with ON DELETE SET NULL',
 $$SELECT count(*)::text FROM pg_constraint WHERE conrelid='public.app_user'::regclass
 AND confrelid='public.employee'::regclass AND contype='f' AND confdeltype='n'
 AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.app_user'::regclass
 AND attname='empno')] AND confkey=ARRAY[(SELECT attnum FROM pg_attribute
 WHERE attrelid='public.employee'::regclass AND attname='empno')]$$,'1');
SELECT pg_temp.expect('normal employee hard delete stays blocked',
 $$DELETE FROM public.employee WHERE empno='Z0086'$$,NULL,'P0001');
SELECT pg_temp.expect('blocked delete preserves both accounts and links',
 $$SELECT count(*)::text FROM public.app_user WHERE id IN
 ('eeeeeeee-0086-4000-8000-000000000003','eeeeeeee-0086-4000-8000-000000000004')
 AND empno='Z0086'$$,'2');
SELECT pg_temp.expect('active account login metadata remains intact',
 $$SELECT (account_status='active' AND NOT is_blocked AND r.role_code='user')::text
 FROM public.app_user JOIN public.app_role r USING(role_id)
 WHERE id='eeeeeeee-0086-4000-8000-000000000003'$$,'true');
ROLLBACK;
