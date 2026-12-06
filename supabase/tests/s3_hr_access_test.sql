-- Issue #266. Run as a database owner after migrations + seed; all fixtures roll back.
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

-- Fails on main before any fixture mutation: every exposed HR table needs RLS.
SELECT pg_temp.expect('all four HR tables have RLS',
    $$SELECT count(*)::text FROM pg_class WHERE oid IN
      ('public.department'::regclass,'public.job'::regclass,
       'public.employee'::regclass,'public.jobhistory'::regclass) AND relrowsecurity$$, '4');

-- Trusted SQL-owner sessions run migrations and seed.sql without an app_user.
SELECT pg_temp.expect('database owner can seed a Department',
 $$INSERT INTO public.department(deptcode,deptname) VALUES ('Z9','Synthetic Seed')$$,NULL);
SELECT pg_temp.expect('database owner can seed a Job',
 $$INSERT INTO public.job(jobcode,jobdesc) VALUES ('Z999','Synthetic Seed')$$,NULL);
SELECT pg_temp.expect('database owner can seed an Employee',
 $$INSERT INTO public.employee(empno,lastname,firstname,gender,birthdate,hiredate)
   VALUES ('Z9999','Seed','Owner','F','1990-01-01','2020-01-01')$$,NULL);
SELECT pg_temp.expect('database owner can seed Job History',
 $$INSERT INTO public.jobhistory(empno,jobcode,effdate,salary,deptcode)
   VALUES ('Z9999','Z999','2020-01-01',50000,'Z9')$$,NULL);

CREATE FUNCTION public.s3_hr_owner_security_definer_probe()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE error_code text;
BEGIN
    UPDATE public.employee SET lastname='Should Not Save' WHERE empno='Z9999';
    RETURN 'updated';
EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS error_code = RETURNED_SQLSTATE;
    RETURN error_code;
END $$;
GRANT EXECUTE ON FUNCTION public.s3_hr_owner_security_definer_probe() TO authenticated;
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect('security-definer writes still require HR rights',
 $$SELECT public.s3_hr_owner_security_definer_probe()$$,'42501');
RESET ROLE;
DROP FUNCTION public.s3_hr_owner_security_definer_probe();

GRANT INSERT ON public.employee TO service_role;
SET LOCAL ROLE service_role;
SELECT pg_temp.expect('service_role still cannot bypass HR action rights',
 $$INSERT INTO public.employee(empno,lastname) VALUES ('Z9998','No Service Role')$$,NULL,'42501');
RESET ROLE;
REVOKE INSERT ON public.employee FROM service_role;

INSERT INTO auth.users(id,email) VALUES
 ('eeeeeeee-0266-4000-8000-000000000001','hr-access-test@hope.example');
INSERT INTO public.app_user(id,email,first_name,last_name,role_id,account_status)
SELECT 'eeeeeeee-0266-4000-8000-000000000001','hr-access-test@hope.example',
       'HR','Test',role_id,'active' FROM public.app_role WHERE role_code='user';

CREATE FUNCTION pg_temp.rights(VARIADIC codes text[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    RESET ROLE;
    DELETE FROM public.user_permission WHERE user_id='eeeeeeee-0266-4000-8000-000000000001';
    INSERT INTO public.user_permission(user_id,right_id)
    SELECT 'eeeeeeee-0266-4000-8000-000000000001',right_id
    FROM public.rights_catalog WHERE right_code=ANY(codes);
    PERFORM set_config('request.jwt.claims',
      '{"sub":"eeeeeeee-0266-4000-8000-000000000001","role":"authenticated"}',true);
    SET LOCAL ROLE authenticated;
END $$;

SET LOCAL ROLE anon;
SELECT pg_temp.expect('anon cannot read department', 'SELECT deptcode FROM public.department LIMIT 1', NULL,'42501');
SELECT pg_temp.expect('anon cannot insert job', $$INSERT INTO public.job(jobcode) VALUES ('Z266')$$,NULL,'42501');
RESET ROLE;

-- All action families are checked independently; no role-wide HR grant is assumed.
DO $test$
DECLARE t text; code text; key_col text; key_value text; value_col text; insert_sql text;
BEGIN
 FOR t,code,key_col,key_value,value_col,insert_sql IN
 SELECT * FROM (VALUES
  ('department','department','deptcode','Z26','deptname',
   $$INSERT INTO public.department(deptcode,deptname) VALUES ('Z26','HR test')$$),
  ('job','job','jobcode','Z266','jobdesc',
   $$INSERT INTO public.job(jobcode,jobdesc) VALUES ('Z266','HR test')$$),
  ('employee','employee','empno','Z0266','lastname',
   $$INSERT INTO public.employee(empno,lastname,birthdate) VALUES ('Z0266','HR test','1990-01-01')$$)
 ) AS cases(t,code,key_col,key_value,value_col,insert_sql)
 LOOP
   PERFORM pg_temp.rights('add_customer');
   PERFORM pg_temp.expect(t||' unrelated right cannot insert',insert_sql,NULL,'42501');
   PERFORM pg_temp.expect(t||' unrelated right cannot read',
      format('SELECT count(%I)::text FROM public.%I',key_col,t),'0');
   PERFORM pg_temp.rights('add_'||code);
   PERFORM pg_temp.expect(t||' add cannot create a deleted row',
      regexp_replace(regexp_replace(insert_sql,'\)\s+VALUES',',is_deleted) VALUES'), '\)$', ',true)'),
      NULL,'42501');
   PERFORM pg_temp.expect(t||' matching add works',insert_sql,NULL);
   -- A right to add does not authorize updates.
   PERFORM pg_temp.expect(t||' add cannot edit',
      format('WITH changed AS (UPDATE public.%I SET %I=''ACT'' WHERE %I=%L RETURNING 1) SELECT count(*)::text FROM changed',
             t,value_col,key_col,key_value),'0');
   PERFORM pg_temp.rights('edit_'||code);
   PERFORM pg_temp.expect(t||' matching edit works',
      format('WITH changed AS (UPDATE public.%I SET %I=''ACT'' WHERE %I=%L RETURNING 1) SELECT count(*)::text FROM changed',
             t,value_col,key_col,key_value),'1');
   PERFORM pg_temp.expect(t||' edit cannot soft delete',
      format('UPDATE public.%I SET is_deleted=true WHERE %I=%L',t,key_col,key_value),NULL,'42501');
   PERFORM pg_temp.rights('delete_'||code);
   PERFORM pg_temp.expect(t||' delete cannot edit data',
      format('UPDATE public.%I SET %I=%L WHERE %I=%L',t,key_col,'BAD',key_col,key_value),NULL,'42501');
   PERFORM pg_temp.expect(t||' hard delete denied',
      format('DELETE FROM public.%I WHERE %I=%L',t,key_col,key_value),NULL,'42501');
   PERFORM pg_temp.expect(t||' stamp read denied',
      format('SELECT stamp FROM public.%I LIMIT 1',t),NULL,'42501');
   PERFORM pg_temp.expect(t||' status read denied',
      format('SELECT is_deleted FROM public.%I LIMIT 1',t),NULL,'42501');
   PERFORM pg_temp.expect(t||' legacy active view denied',
      format('SELECT * FROM public.%I LIMIT 1',t||'_active'),NULL,'42501');
 END LOOP;
 RESET ROLE;
END $test$;

SELECT pg_temp.rights('delete_employee');
SELECT pg_temp.expect('delete-only cannot probe a nonmatching birthdate',
 $$UPDATE public.employee SET birthdate='1991-01-01' WHERE empno='Z0266'$$,NULL,'42501');
SELECT pg_temp.expect('delete-only cannot probe a matching birthdate',
 $$UPDATE public.employee SET birthdate='1990-01-01' WHERE empno='Z0266'$$,NULL,'42501');
SELECT pg_temp.rights('edit_employee');
SELECT pg_temp.expect('editor can assign the unchanged birthdate',
 $$WITH changed AS (UPDATE public.employee SET birthdate='1990-01-01' WHERE empno='Z0266' RETURNING 1)
 SELECT count(*)::text FROM changed$$,'1');
SELECT pg_temp.expect('editor can change the birthdate',
 $$WITH changed AS (UPDATE public.employee SET birthdate='1991-01-01' WHERE empno='Z0266' RETURNING 1)
 SELECT count(*)::text FROM changed$$,'1');
RESET ROLE;
SELECT pg_temp.expect('authorized birthdate change persisted',
 $$SELECT birthdate::text FROM public.employee WHERE empno='Z0266'$$,'1991-01-01');

-- No active history exists yet: model the archive winning before PATCH's UPDATE.
SELECT pg_temp.rights('edit_job','delete_job');
SELECT pg_temp.expect('combined-rights actor can archive job',
 $$WITH changed AS (UPDATE public.job SET is_deleted=true WHERE jobcode='Z266' RETURNING 1)
 SELECT count(*)::text FROM changed$$,'1');
SELECT pg_temp.expect('inactive job content update rejected after archive',
 $$UPDATE public.job SET jobdesc='Archived edit' WHERE jobcode='Z266'$$,NULL,'55000');
SELECT pg_temp.expect('restore cannot also change inactive job content',
 $$UPDATE public.job SET is_deleted=false,jobdesc='Restore edit' WHERE jobcode='Z266'$$,NULL,'55000');
SELECT pg_temp.expect('combined-rights actor can restore job',
 $$WITH changed AS (UPDATE public.job SET is_deleted=false WHERE jobcode='Z266' RETURNING 1)
 SELECT count(*)::text FROM changed$$,'1');
SELECT pg_temp.expect('active job content update still works',
 $$WITH changed AS (UPDATE public.job SET jobdesc='Active edit' WHERE jobcode='Z266' RETURNING 1)
 SELECT count(*)::text FROM changed$$,'1');
SELECT pg_temp.expect('only the active job edit persisted',
 $$SELECT jobdesc FROM public.job WHERE jobcode='Z266'$$,'Active edit');
RESET ROLE;

-- Owner-only fixture setup; this does not emulate or verify the future #241 RPC.
SELECT pg_temp.rights('add_job_history');
RESET ROLE;
INSERT INTO public.jobhistory(empno,jobcode,effdate,salary,deptcode)
VALUES ('Z0266','Z266','2026-01-01',12345,'Z26');
SELECT pg_temp.rights('delete_department');
SELECT pg_temp.expect('delete-only cannot see Job History keys',
 $$SELECT count(empno)::text FROM public.jobhistory$$,'0');
SELECT pg_temp.expect('hidden active history blocks department delete',
 $$UPDATE public.department SET is_deleted=true WHERE deptcode='Z26'$$,NULL,'P0001');
SELECT pg_temp.rights('delete_job');
SELECT pg_temp.expect('hidden active history blocks job delete',
 $$UPDATE public.job SET is_deleted=true WHERE jobcode='Z266'$$,NULL,'P0001');
SELECT pg_temp.rights('delete_employee');
SELECT pg_temp.expect('hidden active history blocks employee delete',
 $$UPDATE public.employee SET is_deleted=true WHERE empno='Z0266'$$,NULL,'P0001');
SELECT pg_temp.rights('add_job_history','edit_job_history','delete_job_history');
SELECT pg_temp.expect('history action rights do not grant history reads',
 'SELECT count(empno)::text FROM public.jobhistory','0');
SELECT pg_temp.rights('view_job_history','add_job_history','edit_job_history','delete_job_history');
SELECT pg_temp.expect('history view right permits nonsensitive key reads',
 $$SELECT count(empno)::text FROM public.jobhistory WHERE empno='Z0266'$$,'1');
SELECT pg_temp.expect('history insert remains RPC-only even with all rights',
 $$INSERT INTO public.jobhistory(empno,jobcode,effdate,salary,deptcode)
 VALUES ('Z0266','Z266','2026-02-01',12345,'Z26')$$,NULL,'42501');
SELECT pg_temp.expect('history update remains RPC-only even with all rights',
 $$UPDATE public.jobhistory SET salary=15000 WHERE empno='Z0266'$$,NULL,'42501');
SELECT pg_temp.expect('history delete remains RPC-only even with all rights',
 $$UPDATE public.jobhistory SET is_deleted=true WHERE empno='Z0266'$$,NULL,'42501');
SELECT pg_temp.expect('history restore remains RPC-only even with all rights',
 $$UPDATE public.jobhistory SET is_deleted=false WHERE empno='Z0266'$$,NULL,'42501');
SELECT pg_temp.expect('history hard delete denied',
 $$DELETE FROM public.jobhistory WHERE empno='Z0266'$$,NULL,'42501');
SELECT pg_temp.expect('history legacy view denied','SELECT * FROM public.jobhistory_active',NULL,'42501');
SELECT pg_temp.expect('history status denied','SELECT is_deleted FROM public.jobhistory',NULL,'42501');
SELECT pg_temp.expect('history stamp denied','SELECT stamp FROM public.jobhistory',NULL,'42501');
SELECT pg_temp.expect('salary cannot be read', 'SELECT salary FROM public.jobhistory LIMIT 1',NULL,'42501');
SELECT pg_temp.expect('salary cannot be filtered', 'SELECT empno FROM public.jobhistory WHERE salary=15000',NULL,'42501');
SELECT pg_temp.expect('birthdate cannot be read', 'SELECT birthdate FROM public.employee LIMIT 1',NULL,'42501');
RESET ROLE;
-- Remove the fixture's active child as owner so parent delete/restore can be exercised.
UPDATE public.jobhistory SET is_deleted=true WHERE empno='Z0266';
SELECT pg_temp.rights('add_sale');
RESET ROLE;
INSERT INTO public.sales(transno,empno) VALUES ('Z266SALE','Z0266');
RESET ROLE;
SELECT pg_temp.rights('delete_employee');
SELECT pg_temp.expect('active sale also blocks employee delete',
 $$UPDATE public.employee SET is_deleted=true WHERE empno='Z0266'$$,NULL,'P0001');
RESET ROLE;
SELECT pg_temp.rights('delete_sale');
RESET ROLE;
UPDATE public.sales SET is_deleted=true WHERE transno='Z266SALE';
RESET ROLE;

DO $test$
DECLARE t text; code text; k text; v text;
BEGIN
 FOR t,code,k,v IN SELECT * FROM (VALUES
 ('employee','employee','empno','Z0266'),
 ('job','job','jobcode','Z266'), ('department','department','deptcode','Z26')
 ) AS cases(t,code,k,v)
 LOOP
   PERFORM pg_temp.rights('delete_'||code);
   PERFORM pg_temp.expect(t||' matching delete works',
     format('WITH changed AS (UPDATE public.%I SET is_deleted=true WHERE %I=%L RETURNING 1) SELECT count(*)::text FROM changed',t,k,v),'1');
   PERFORM pg_temp.expect(t||' matching restore works',
     format('WITH changed AS (UPDATE public.%I SET is_deleted=false WHERE %I=%L RETURNING 1) SELECT count(*)::text FROM changed',t,k,v),'1');
   EXECUTE format('UPDATE public.%I SET is_deleted=true WHERE %I=%L',t,k,v);
   PERFORM pg_temp.rights('edit_'||code);
   PERFORM pg_temp.expect(t||' edit cannot access deleted row',
     format('WITH changed AS (UPDATE public.%I SET is_deleted=false WHERE %I=%L RETURNING 1) SELECT count(*)::text FROM changed',t,k,v),'0');
 END LOOP;
 RESET ROLE;
END $test$;
SELECT pg_temp.rights('edit_employee','delete_employee');
SELECT pg_temp.expect('inactive Employee content change rejected even with delete right',
 $$UPDATE public.employee SET lastname='Archived edit' WHERE empno='Z0266'$$,NULL,'55000');
SELECT pg_temp.expect('Employee restore cannot also change content',
 $$UPDATE public.employee SET is_deleted=false,lastname='Restore edit' WHERE empno='Z0266'$$,NULL,'55000');
SELECT pg_temp.expect('standalone Employee restore remains available',
 $$WITH changed AS (UPDATE public.employee SET is_deleted=false WHERE empno='Z0266' RETURNING 1)
 SELECT count(*)::text FROM changed$$,'1');
SELECT pg_temp.expect('active Employee content edit works after restore',
 $$WITH changed AS (UPDATE public.employee SET lastname='Restored edit' WHERE empno='Z0266' RETURNING 1)
 SELECT count(*)::text FROM changed$$,'1');
RESET ROLE;
SELECT pg_temp.expect('all three direct-write HR tables retain audit stamps',
 $$SELECT count(DISTINCT table_name)::text FROM public.audit_log
   WHERE record_key LIKE 'Z%' AND table_name IN ('department','job','employee','jobhistory')
   AND action='RESTORE' AND new_values->>'stamp' LIKE 'RESTORE %'$$,'3');
SELECT pg_temp.expect('update policies check old and new rows',
 $$SELECT count(*)::text FROM pg_policy WHERE polrelid IN
 ('public.department'::regclass,'public.job'::regclass,'public.employee'::regclass,'public.jobhistory'::regclass)
 AND polcmd='w' AND polqual IS NOT NULL AND polwithcheck IS NOT NULL$$,'4');
SELECT pg_temp.expect('child trigger has no client execution grant',
 $$SELECT bool_and(NOT has_function_privilege(r,'app_private.check_hr_children()','EXECUTE'))::text
 FROM unnest(ARRAY['anon','authenticated','service_role']) AS r$$,'true');
SELECT pg_temp.expect('child trigger uses fixed search path',
 $$SELECT (prosecdef AND proconfig = ARRAY['search_path=""'])::text FROM pg_proc
 WHERE oid='app_private.check_hr_children()'::regprocedure$$,'true');

SELECT pg_temp.expect('inactive job guard has no client execution grant',
 $$SELECT bool_and(NOT has_function_privilege(r,'app_private.guard_inactive_job_content()','EXECUTE'))::text
 FROM unnest(ARRAY['anon','authenticated','service_role']) AS r$$,'true');
SELECT pg_temp.expect('inactive job guard is invoker with fixed search path',
 $$SELECT (NOT prosecdef AND proconfig = ARRAY['search_path=""'])::text FROM pg_proc
 WHERE oid='app_private.guard_inactive_job_content()'::regprocedure$$,'true');

SELECT pg_temp.expect('inactive Employee guard has no client execution grant',
 $$SELECT bool_and(NOT has_function_privilege(r,'app_private.guard_inactive_employee_content()','EXECUTE'))::text
 FROM unnest(ARRAY['anon','authenticated','service_role']) AS r$$,'true');
SELECT pg_temp.expect('inactive Employee guard is invoker with fixed search path',
 $$SELECT (NOT prosecdef AND proconfig = ARRAY['search_path=""'])::text FROM pg_proc
 WHERE oid='app_private.guard_inactive_employee_content()'::regprocedure$$,'true');

SELECT pg_temp.rights('edit_job');
RESET ROLE;
UPDATE public.app_user SET is_blocked=true WHERE id='eeeeeeee-0266-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect('blocked account loses HR visibility','SELECT count(jobcode)::text FROM public.job','0');
SELECT pg_temp.expect('blocked account cannot write',
 $$WITH changed AS (UPDATE public.job SET jobdesc='Blocked' WHERE jobcode='PR1' RETURNING 1)
 SELECT count(*)::text FROM changed$$,'0');
RESET ROLE;
UPDATE public.app_user SET is_blocked=false,account_status='pending'
 WHERE id='eeeeeeee-0266-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect('pending account loses HR visibility','SELECT count(jobcode)::text FROM public.job','0');
RESET ROLE;
UPDATE public.app_user SET account_status='active' WHERE id='eeeeeeee-0266-4000-8000-000000000001';
SELECT pg_temp.rights('view_job_history');
SELECT pg_temp.expect('view right alone cannot edit history',
 $$WITH changed AS (UPDATE public.jobhistory SET salary=1 WHERE empno='00001' RETURNING 1)
 SELECT count(*)::text FROM changed$$,NULL,'42501');
SELECT set_config('request.jwt.claims','{}',true);
SELECT pg_temp.expect('no JWT subject means no history visibility','SELECT count(empno)::text FROM public.jobhistory','0');
RESET ROLE;

DO $test$
DECLARE t text; col text;
BEGIN
 FOR t,col IN SELECT * FROM (VALUES ('department','deptcode'),('job','jobcode'),
    ('employee','empno'),('jobhistory','empno')) AS cases(t,col)
 LOOP
   SET LOCAL ROLE anon;
   PERFORM pg_temp.expect(t||' anon read denied',format('SELECT %I FROM public.%I LIMIT 1',col,t),NULL,'42501');
   PERFORM pg_temp.expect(t||' anon update denied',format('UPDATE public.%I SET is_deleted=true',t),NULL,'42501');
   PERFORM pg_temp.expect(t||' anon truncate denied',format('TRUNCATE public.%I',t),NULL,'42501');
   RESET ROLE;
 END LOOP;
END $test$;
SELECT pg_temp.expect('HR catalogue retains its 13 rights',
    $$SELECT count(*)::text FROM public.rights_catalog
      JOIN public.module USING (module_id) WHERE module_code = 'human_resources'$$, '13');
ROLLBACK;
