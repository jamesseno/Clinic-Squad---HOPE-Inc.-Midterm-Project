-- S4-DBA-03: report outputs, rights, date rules, and private Job History.
-- Run after main setup, HR access, DBA-01, DBA-02, and report migrations
-- in a disposable database. All fixtures and role overrides roll back.

BEGIN;

CREATE TEMP TABLE pg_temp._s4_report_results (
    id integer PRIMARY KEY,
    name text NOT NULL,
    ok boolean NOT NULL,
    detail text NOT NULL
);

CREATE OR REPLACE FUNCTION pg_temp.check_report(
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
    INSERT INTO pg_temp._s4_report_results (id, name, ok, detail)
    VALUES (p_id, p_name, p_ok, p_detail)
    ON CONFLICT (id) DO UPDATE
    SET name = EXCLUDED.name,
        ok = EXCLUDED.ok,
        detail = EXCLUDED.detail;
END
$$;
GRANT EXECUTE ON FUNCTION pg_temp.check_report(integer, text, boolean, text)
    TO authenticated;

INSERT INTO auth.users (id, email) VALUES
    ('eeeeeeee-0000-4000-8000-000000000081', 's4-report-all@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000082', 's4-report-history-user@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000083', 's4-report-history-admin@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000084', 's4-report-admin-no-history@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000085', 's4-report-history-superadmin@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000086', 's4-report-top-sales@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000087', 's4-report-no-right@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000088', 's4-report-blocked@hope.example'),
    ('eeeeeeee-0000-4000-8000-000000000090', 's4-report-fixture@hope.example')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_user (
    id, email, first_name, last_name, role_id, account_status, is_blocked
)
SELECT v.id, v.email, v.first_name, v.last_name, r.role_id, 'active', v.is_blocked
FROM (
    VALUES
      ('eeeeeeee-0000-4000-8000-000000000081'::uuid, 's4-report-all@hope.example', 'Report', 'All', 'user', false),
      ('eeeeeeee-0000-4000-8000-000000000082'::uuid, 's4-report-history-user@hope.example', 'History', 'User', 'user', false),
      ('eeeeeeee-0000-4000-8000-000000000083'::uuid, 's4-report-history-admin@hope.example', 'History', 'Admin', 'admin', false),
      ('eeeeeeee-0000-4000-8000-000000000084'::uuid, 's4-report-admin-no-history@hope.example', 'Admin', 'NoHistory', 'admin', false),
      ('eeeeeeee-0000-4000-8000-000000000085'::uuid, 's4-report-history-superadmin@hope.example', 'History', 'Superadmin', 'superadmin', false),
      ('eeeeeeee-0000-4000-8000-000000000086'::uuid, 's4-report-top-sales@hope.example', 'Sales', 'Only', 'user', false),
      ('eeeeeeee-0000-4000-8000-000000000087'::uuid, 's4-report-no-right@hope.example', 'No', 'Rights', 'user', false),
      ('eeeeeeee-0000-4000-8000-000000000088'::uuid, 's4-report-blocked@hope.example', 'Blocked', 'Report', 'user', true),
      ('eeeeeeee-0000-4000-8000-000000000090'::uuid, 's4-report-fixture@hope.example', 'Fixture', 'Writer', 'superadmin', false)
) AS v(id, email, first_name, last_name, role_code, is_blocked)
JOIN public.app_role AS r ON r.role_code = v.role_code
ON CONFLICT (id) DO UPDATE
SET role_id = EXCLUDED.role_id,
    account_status = 'active',
    is_blocked = EXCLUDED.is_blocked;

-- Prove the history report does not rely on a mutation right.
DELETE FROM public.role_permission AS rp
USING public.app_role AS r, public.rights_catalog AS rc
WHERE rp.role_id = r.role_id
  AND rp.right_id = rc.right_id
  AND r.role_code IN ('admin', 'superadmin')
  AND rc.right_code IN ('view_job_history', 'delete_job_history');

INSERT INTO public.user_permission (user_id, right_id)
SELECT v.user_id, rc.right_id
FROM (
    VALUES
      ('eeeeeeee-0000-4000-8000-000000000081'::uuid, 'top_customers'),
      ('eeeeeeee-0000-4000-8000-000000000081'::uuid, 'product_master_list'),
      ('eeeeeeee-0000-4000-8000-000000000081'::uuid, 'top_products'),
      ('eeeeeeee-0000-4000-8000-000000000081'::uuid, 'active_employees'),
      ('eeeeeeee-0000-4000-8000-000000000081'::uuid, 'all_employees'),
      ('eeeeeeee-0000-4000-8000-000000000081'::uuid, 'employee_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000081'::uuid, 'top_sales'),
      ('eeeeeeee-0000-4000-8000-000000000082'::uuid, 'active_employees'),
      ('eeeeeeee-0000-4000-8000-000000000082'::uuid, 'all_employees'),
      ('eeeeeeee-0000-4000-8000-000000000082'::uuid, 'employee_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000082'::uuid, 'view_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000082'::uuid, 'delete_employee'),
      ('eeeeeeee-0000-4000-8000-000000000083'::uuid, 'active_employees'),
      ('eeeeeeee-0000-4000-8000-000000000083'::uuid, 'all_employees'),
      ('eeeeeeee-0000-4000-8000-000000000083'::uuid, 'employee_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000083'::uuid, 'view_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000083'::uuid, 'delete_employee'),
      ('eeeeeeee-0000-4000-8000-000000000084'::uuid, 'active_employees'),
      ('eeeeeeee-0000-4000-8000-000000000084'::uuid, 'all_employees'),
      ('eeeeeeee-0000-4000-8000-000000000084'::uuid, 'employee_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000085'::uuid, 'active_employees'),
      ('eeeeeeee-0000-4000-8000-000000000085'::uuid, 'all_employees'),
      ('eeeeeeee-0000-4000-8000-000000000085'::uuid, 'employee_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000085'::uuid, 'view_job_history'),
      ('eeeeeeee-0000-4000-8000-000000000085'::uuid, 'delete_employee'),
      ('eeeeeeee-0000-4000-8000-000000000086'::uuid, 'top_sales'),
      ('eeeeeeee-0000-4000-8000-000000000088'::uuid, 'top_sales')
) AS v(user_id, right_code)
JOIN public.rights_catalog AS rc
  ON rc.right_code = v.right_code
 AND rc.is_active
ON CONFLICT (user_id, right_id) DO UPDATE
SET is_deleted = false,
    deleted_at = NULL;

SELECT pg_temp.check_report(
    1,
    'All seven report rights exist in the Reports module',
    (
        SELECT count(*)
        FROM public.rights_catalog AS rc
        JOIN public.module AS m USING (module_id)
        WHERE m.module_code = 'reports'
          AND rc.right_code IN (
              'top_customers', 'product_master_list', 'top_products',
              'active_employees', 'all_employees',
              'employee_job_history', 'top_sales'
          )
          AND rc.is_active
    ) = 7,
    'The seven report functions map to active catalogue rights.'
);

SELECT pg_temp.check_report(
    2,
    'Only authenticated can execute the seven report entry points',
    (
        SELECT count(*) = 7
           AND bool_and(has_function_privilege('authenticated', p.oid, 'EXECUTE'))
           AND bool_and(NOT has_function_privilege('anon', p.oid, 'EXECUTE'))
           AND bool_and(NOT has_function_privilege('service_role', p.oid, 'EXECUTE'))
        FROM pg_catalog.pg_proc AS p
        JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN (
              'report_top_customers', 'report_product_master_list',
              'report_top_products', 'report_top_sales',
              'report_active_employees', 'report_all_employees',
              'report_employee_job_history'
          )
    ),
    'Report functions are private to the authenticated app path.'
);

SELECT pg_temp.check_report(
    3,
    'The internal sales-line helper is not executable by API roles',
    NOT has_function_privilege('authenticated', 'app_private.report_sales_line_data(date,date,character varying)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'app_private.report_sales_line_data(date,date,character varying)', 'EXECUTE')
    AND NOT has_function_privilege('service_role', 'app_private.report_sales_line_data(date,date,character varying)', 'EXECUTE'),
    'Only the SECURITY DEFINER report owner may call the internal helper.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000090","email":"s4-report-fixture@hope.example","role":"authenticated"}';

INSERT INTO public.customer (custno, custname, address, payterm)
VALUES
    ('C9301', 'Report Customer One', 'Local test', 'COD'),
    ('C9302', 'Report Customer Two', 'Local test', 'COD'),
    ('C9303', 'Empty Customer', 'Local test', 'COD'),
    ('C9304', 'Deleted Customer', 'Local test', 'COD');

INSERT INTO public.product (prodcode, description, unit)
VALUES
    ('P93001', 'Report Product One', 'ea'),
    ('P93002', 'Report Product Two', 'ea'),
    ('P93003', 'Deleted Report Product', 'ea'),
    ('P93004', 'No Price Product', 'ea');

INSERT INTO public.pricehist (prodcode, effdate, unitprice)
VALUES
    ('P93001', '2099-01-01', 5.25),
    ('P93001', '2099-06-01', 8.50),
    ('P93001', '2099-06-05', 7.77),
    ('P93001', '2099-07-01', 99.00),
    ('P93002', '2099-01-01', 2.00),
    ('P93003', '2099-01-01', 100.00);

UPDATE public.pricehist
SET is_deleted = true
WHERE prodcode = 'P93001' AND effdate = '2099-06-05';
UPDATE public.pricehist
SET is_deleted = true
WHERE prodcode = 'P93003';
UPDATE public.product
SET is_deleted = true
WHERE prodcode = 'P93003';

INSERT INTO public.employee (
    empno, lastname, firstname, gender, hiredate, sepdate
)
VALUES
    ('R9301', 'Alpha', 'Active', 'F', '2090-01-01', NULL),
    ('R9302', 'Bravo', 'Separated', 'M', '2090-01-01', '2099-06-01'),
    ('R9303', 'Charlie', 'Incomplete', 'F', '2090-01-01', NULL),
    ('R9304', 'Delta', 'Deleted', 'M', '2090-01-01', NULL),
    ('R9305', 'Future', 'Hire', 'F', '2100-01-01', NULL),
    ('R9306', 'Echo', 'Tied Position', 'F', '2090-01-01', NULL);
UPDATE public.employee SET is_deleted = true WHERE empno = 'R9304';

INSERT INTO public.job (jobcode, jobdesc)
VALUES ('J930', 'Report Job'), ('J931', 'Archive Job');
INSERT INTO public.department (deptcode, deptname)
VALUES ('D93', 'Report Dept'), ('D94', 'Archive Dept');

INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
VALUES
    ('R9301', 'J930', '2090-01-01', 1111.11, 'D93'),
    ('R9302', 'J930', '2090-01-01', 3333.33, 'D93'),
    ('R9303', 'J930', '2090-01-01', 4444.44, 'D93');
INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode, is_deleted)
VALUES ('R9301', 'J931', '2095-01-01', 2222.22, 'D94', true);

-- Simulate legacy tied assignments; disable and restore the uniqueness trigger only if present.
DO $$
DECLARE
    v_trigger_mode "char";
BEGIN
    SELECT tgenabled
    INTO v_trigger_mode
    FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'public.jobhistory'::regclass
      AND tgname = 'jobhistory_no_dup_effdate'
      AND NOT tgisinternal;

    IF v_trigger_mode IN ('O', 'A') THEN
        EXECUTE 'ALTER TABLE public.jobhistory DISABLE TRIGGER jobhistory_no_dup_effdate';
    END IF;

    INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
    VALUES
        ('R9306', 'J930', '2095-01-01', 5555.55, 'D93'),
        ('R9306', 'J931', '2095-01-01', 6666.66, 'D94');

    IF v_trigger_mode = 'O' THEN
        EXECUTE 'ALTER TABLE public.jobhistory ENABLE TRIGGER jobhistory_no_dup_effdate';
    ELSIF v_trigger_mode = 'R' THEN
        EXECUTE 'ALTER TABLE public.jobhistory ENABLE REPLICA TRIGGER jobhistory_no_dup_effdate';
    ELSIF v_trigger_mode = 'A' THEN
        EXECUTE 'ALTER TABLE public.jobhistory ENABLE ALWAYS TRIGGER jobhistory_no_dup_effdate';
    END IF;
END
$$;

INSERT INTO public.sales (transno, salesdate, custno, empno)
VALUES
    ('T9300001', '2099-05-01', 'C9301', 'R9301'),
    ('T9300002', '2099-06-15', 'C9301', 'R9301'),
    ('T9300003', '2099-05-15', 'C9302', 'R9302'),
    ('T9300004', '2099-06-10', 'C9301', 'R9303'),
    ('T9300005', '2099-06-16', 'C9301', 'R9301'),
    ('T9300006', '2099-06-12', 'C9302', 'R9303'),
    ('T9300007', '2099-05-05', 'C9301', 'R9301'),
    ('T9300008', '2099-06-10', 'C9303', 'R9302'),
    ('T9300009', '2099-06-20', 'C9301', 'R9301'),
    ('T9300010', '2099-06-20', 'C9301', 'R9301');

INSERT INTO public.salesdetail (transno, prodcode, quantity)
VALUES
    ('T9300001', 'P93001', 2.00),
    ('T9300002', 'P93001', 3.00),
    ('T9300003', 'P93002', 4.00),
    ('T9300004', 'P93001', 1.00),
    ('T9300004', 'P93004', 1.00),
    ('T9300005', 'P93001', 1.00),
    ('T9300006', 'P93002', NULL),
    ('T9300007', 'P93001', 20.00),
    ('T9300009', 'P93002', 3.00),
    ('T9300010', 'P93001', 1.00);
UPDATE public.salesdetail SET is_deleted = true WHERE transno = 'T9300007';
UPDATE public.sales SET is_deleted = true WHERE transno = 'T9300007';

SELECT pg_temp.check_report(
    4,
    'The upstream sales totals preserve empty and incomplete states',
    (SELECT transaction_total = 0.00
     FROM public.sales_transaction_totals_active WHERE transno = 'T9300008')
    AND (SELECT transaction_total IS NULL
         FROM public.sales_transaction_totals_active WHERE transno = 'T9300004')
    AND (SELECT transaction_total IS NULL
         FROM public.sales_transaction_totals_active WHERE transno = 'T9300006')
    AND NOT EXISTS (SELECT 1 FROM public.sales_transaction_totals_active WHERE transno = 'T9300007'),
    'Empty active sales are zero, incomplete sales remain NULL, and deleted sales are absent.'
);

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000081","email":"s4-report-all@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;

SELECT pg_temp.check_report(
    5,
    'Product Master List selects the latest eligible active price',
    EXISTS (
        SELECT 1 FROM public.report_product_master_list('2099-06-01') AS report
        WHERE report.prodcode = 'P93001'
          AND report.effdate = '2099-06-01'
          AND report.unitprice = 8.50
    )
    AND EXISTS (
        SELECT 1 FROM public.report_product_master_list('2099-05-31') AS report
        WHERE report.prodcode = 'P93001'
          AND report.effdate = '2099-01-01'
          AND report.unitprice = 5.25
    ),
    'The as-of date includes an effective price on that date and ignores later prices.'
);
SELECT pg_temp.check_report(
    6,
    'Product Master List ignores deleted prices/products and preserves missing price as NULL',
    EXISTS (
        SELECT 1 FROM public.report_product_master_list('2099-06-10') AS report
        WHERE report.prodcode = 'P93001'
          AND report.effdate = '2099-06-01'
          AND report.unitprice = 8.50
    )
    AND EXISTS (
        SELECT 1 FROM public.report_product_master_list('2099-06-10') AS report
        WHERE report.prodcode = 'P93004'
          AND report.effdate IS NULL
          AND report.unitprice IS NULL
    )
    AND NOT EXISTS (
        SELECT 1 FROM public.report_product_master_list('2099-06-10')
        WHERE prodcode = 'P93003'
    ),
    'Soft-deleted rows are excluded; an active product without a price remains visible with NULL price fields.'
);

SELECT pg_temp.check_report(
    7,
    'Active Employees applies hire, separation, and soft-delete dates',
    EXISTS (SELECT 1 FROM public.report_active_employees('2099-06-15', 'R9301'))
    AND EXISTS (SELECT 1 FROM public.report_active_employees('2099-05-31', 'R9302'))
    AND NOT EXISTS (SELECT 1 FROM public.report_active_employees('2099-06-01', 'R9302'))
    AND NOT EXISTS (SELECT 1 FROM public.report_active_employees('2099-06-15', 'R9304'))
    AND NOT EXISTS (SELECT 1 FROM public.report_active_employees('2099-06-15', 'R9305')),
    'Separated employees are active before, but not on, their separation date; deleted and future hires are excluded.'
);
SELECT pg_temp.check_report(
    8,
    'Active Employees hides job labels without view_job_history',
    EXISTS (
        SELECT 1 FROM public.report_active_employees('2099-06-15', 'R9301') AS report
        WHERE report.jobcode IS NULL
          AND report.jobdesc IS NULL
          AND report.deptcode IS NULL
          AND report.deptname IS NULL
    ),
    'The employee report right alone does not disclose Job History labels.'
);

SELECT pg_temp.check_report(
    9,
    'All Employees returns separated but not future or deleted employees without delete_employee',
    EXISTS (SELECT 1 FROM public.report_all_employees('2099-06-15', 'R9301'))
    AND EXISTS (SELECT 1 FROM public.report_all_employees('2099-06-15', 'R9302'))
    AND NOT EXISTS (SELECT 1 FROM public.report_all_employees('2099-06-15', 'R9304'))
    AND NOT EXISTS (SELECT 1 FROM public.report_all_employees('2099-06-15', 'R9305'))
    AND EXISTS (
        SELECT 1 FROM public.report_all_employees('2099-06-15', 'R9301') AS report
        WHERE report.jobcode IS NULL AND report.jobdesc IS NULL
    ),
    'All Employees includes separated records as of the date, omits deleted rows without delete_employee, and gates job labels.'
);
DO $$
DECLARE
    active_tie_rejected boolean := false;
    all_tie_rejected boolean := false;
    active_error text;
    all_error text;
BEGIN
    BEGIN
        PERFORM 1 FROM public.report_active_employees('2099-06-15', 'R9306');
    EXCEPTION WHEN check_violation THEN
        active_tie_rejected := true;
        GET STACKED DIAGNOSTICS active_error = MESSAGE_TEXT;
    END;
    BEGIN
        PERFORM 1 FROM public.report_all_employees('2099-06-15', 'R9306');
    EXCEPTION WHEN check_violation THEN
        all_tie_rejected := true;
        GET STACKED DIAGNOSTICS all_error = MESSAGE_TEXT;
    END;
    PERFORM pg_temp.check_report(
        30,
        'Active Employees fails closed on tied latest assignments',
        active_tie_rejected
        AND active_error = 'Multiple active Job History assignments share the latest eligible effective date; current position is ambiguous.',
        COALESCE(active_error, 'No controlled tie error was raised.')
    );
    PERFORM pg_temp.check_report(
        31,
        'All Employees fails closed on tied latest assignments',
        all_tie_rejected
        AND all_error = 'Multiple active Job History assignments share the latest eligible effective date; current position is ambiguous.',
        COALESCE(all_error, 'No controlled tie error was raised.')
    );
END
$$;

RESET ROLE;
SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000082","email":"s4-report-history-user@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_report(
    10,
    'Active Employees exposes only active job labels to a history viewer',
    EXISTS (
        SELECT 1 FROM public.report_active_employees('2099-06-15', 'R9301') AS report
        WHERE report.jobcode = 'J930'
          AND report.jobdesc = 'Report Job'
          AND report.deptcode = 'D93'
          AND report.deptname = 'Report Dept'
    ),
    'An active history viewer receives the active effective job and department.'
);
SELECT pg_temp.check_report(
    11,
    'All Employees includes deleted employees only with delete_employee',
    EXISTS (
        SELECT 1 FROM public.report_all_employees('2099-06-15', 'R9304') AS report
        WHERE report.empno = 'R9304' AND report.is_deleted
    )
    AND EXISTS (
        SELECT 1 FROM public.report_all_employees('2099-06-15', 'R9301') AS report
        WHERE report.jobcode = 'J930'
    ),
    'The separate delete_employee right controls deleted Employee rows; Job History labels require view_job_history.'
);
SELECT pg_temp.check_report(
    12,
    'User-role Employee Job History returns active rows only',
    (SELECT count(*) = 1
     FROM public.report_employee_job_history('R9301', '2090-01-01', '2099-12-31'))
    AND EXISTS (
        SELECT 1 FROM public.report_employee_job_history('R9301', '2090-01-01', '2099-12-31') AS report
        WHERE report.jobcode = 'J930'
          AND report.salary = 1111.11
          AND NOT report.is_deleted
    )
    AND NOT EXISTS (
        SELECT 1 FROM public.report_employee_job_history('R9301', '2090-01-01', '2099-12-31')
        WHERE jobcode = 'J931'
    ),
    'Users with both report and view rights see active retained history, but not archived salaries.'
);
SELECT pg_temp.check_report(
    29,
    'Active and All Employees return one normal current position',
    (SELECT count(*) = 1 AND bool_and(jobcode = 'J930')
     FROM public.report_active_employees('2099-06-15', 'R9301'))
    AND (SELECT count(*) = 1 AND bool_and(jobcode = 'J930')
         FROM public.report_all_employees('2099-06-15', 'R9301')),
    'A single latest eligible active assignment is returned by both reports to a history viewer.'
);
SELECT pg_temp.check_report(
    32,
    'Employee Job History retains and orders same-date assignments by jobcode',
    (
        SELECT count(*) = 2
           AND array_agg(report.jobcode ORDER BY report.ordinality) = ARRAY['J930', 'J931']::varchar[]
        FROM public.report_employee_job_history('R9306', '2090-01-01', '2099-12-31')
            WITH ORDINALITY AS report(
                empno, lastname, firstname, jobcode, jobdesc,
                deptcode, deptname, effdate, salary, is_deleted, ordinality
            )
    ),
    'The history report keeps both assignments and breaks equal-date ties by ascending jobcode.'
);
RESET ROLE;

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000083","email":"s4-report-history-admin@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_report(
    13,
    'Admin with view_job_history reads archived salary without delete_job_history',
    app_private.current_role_code() = 'admin'
    AND NOT app_private.has_right('delete_job_history')
    AND (SELECT count(*) = 2
         FROM public.report_employee_job_history('R9301', '2090-01-01', '2099-12-31'))
    AND EXISTS (
        SELECT 1 FROM public.report_employee_job_history('R9301', '2090-01-01', '2099-12-31') AS report
        WHERE report.jobcode = 'J931'
          AND report.salary = 2222.22
          AND report.is_deleted
    ),
    'Admin with the explicit view right may read all retained history; delete permission is not a read gate.'
);
RESET ROLE;

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000085","email":"s4-report-history-superadmin@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_report(
    14,
    'Superadmin with view_job_history reads archived salary without delete_job_history',
    app_private.current_role_code() = 'superadmin'
    AND NOT app_private.has_right('delete_job_history')
    AND EXISTS (
        SELECT 1 FROM public.report_employee_job_history('R9301', '2090-01-01', '2099-12-31') AS report
        WHERE report.jobcode = 'J931'
          AND report.salary = 2222.22
          AND report.is_deleted
    ),
    'Superadmin archive visibility follows view_job_history, not delete_job_history.'
);
RESET ROLE;

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000084","email":"s4-report-admin-no-history@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $$
DECLARE
    denied boolean := false;
BEGIN
    BEGIN
        PERFORM 1 FROM public.report_employee_job_history('R9301');
    EXCEPTION WHEN insufficient_privilege THEN
        denied := true;
    END;
    PERFORM pg_temp.check_report(
        15,
        'Admin with the report right but without view_job_history is denied salary history',
        denied AND NOT app_private.has_right('view_job_history'),
        'Admin role and Employee Job History report access do not replace the required history-view right.'
    );
END
$$;
RESET ROLE;

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000081","email":"s4-report-all@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_report(
    16,
    'Top Customers reconciles exact sales totals and date boundaries',
    (SELECT count(*) = 1
     FROM public.report_top_customers('2099-05-01', '2099-06-15', 1, 'R9301'))
    AND EXISTS (
        SELECT 1 FROM public.report_top_customers('2099-05-01', '2099-06-15', 1, 'R9301') AS report
        WHERE report.rank = 1
          AND report.custno = 'C9301'
          AND report.total_sales = 36.00
    ),
    'The 5.25 × 2 and 8.50 × 3 sales on inclusive date boundaries total 36.00.'
);
SELECT pg_temp.check_report(
    17,
    'Top Customers applies employee filters and includes zero-total active sales',
    (SELECT count(*) = 2
     FROM public.report_top_customers('2099-05-15', '2099-06-10', 100, 'R9302'))
    AND EXISTS (
        SELECT 1 FROM public.report_top_customers('2099-05-15', '2099-06-10', 100, 'R9302')
        WHERE custno = 'C9302' AND total_sales = 8.00
    )
    AND EXISTS (
        SELECT 1 FROM public.report_top_customers('2099-05-15', '2099-06-10', 100, 'R9302')
        WHERE custno = 'C9303' AND total_sales = 0.00
    ),
    'The employee/date scope includes a complete sale and the empty active sale at 0.00.'
);
SELECT pg_temp.check_report(
    18,
    'Top Products reconciles quantity and amount totals',
    EXISTS (
        SELECT 1 FROM public.report_top_products('2099-05-01', '2099-06-15', 1, 'R9301') AS report
        WHERE report.rank = 1
          AND report.prodcode = 'P93001'
          AND report.total_qty = 5.00
          AND report.total_amount = 36.00
    ),
    'Two products sold at 5.25 and three at 8.50 reconcile to quantity 5 and 36.00.'
);
SELECT pg_temp.check_report(
    19,
    'Top Products applies date and employee filters',
    EXISTS (
        SELECT 1 FROM public.report_top_products('2099-05-15', '2099-06-10', 1, 'R9302') AS report
        WHERE report.prodcode = 'P93002'
          AND report.total_qty = 4.00
          AND report.total_amount = 8.00
    ),
    'Top Products uses the same inclusive date and employee scope as Top Customers.'
);
-- Student Guide §3.7 Figure 30 names this report Top Products by Sales Amount.
SELECT pg_temp.check_report(
    33,
    'Top Products ranks by sales amount when quantity order differs',
    (
        SELECT COALESCE(
            count(*) = 2
            AND bool_and(
                (prodcode = 'P93001' AND rank = 1 AND total_qty = 1.00 AND total_amount = 8.50)
                OR (prodcode = 'P93002' AND rank = 2 AND total_qty = 3.00 AND total_amount = 6.00)
            )
            AND max(total_qty) FILTER (WHERE prodcode = 'P93002')
                > max(total_qty) FILTER (WHERE prodcode = 'P93001')
            AND max(total_amount) FILTER (WHERE prodcode = 'P93001')
                > max(total_amount) FILTER (WHERE prodcode = 'P93002'),
            false
        )
        FROM public.report_top_products('2099-06-20', '2099-06-20', 2, 'R9301')
    ),
    'P93002 has more units, but P93001 has the higher sales amount and ranks first.'
);
SELECT pg_temp.check_report(
    20,
    'Top Sales ranks complete transaction totals and honors inclusive end date',
    (SELECT count(*) = 2
     FROM public.report_top_sales('2099-05-01', '2099-06-15', 2, 'R9301'))
    AND EXISTS (
        SELECT 1 FROM public.report_top_sales('2099-05-01', '2099-06-15', 2, 'R9301')
        WHERE rank = 1 AND transno = 'T9300002' AND total_amount = 25.50
    )
    AND EXISTS (
        SELECT 1 FROM public.report_top_sales('2099-05-01', '2099-06-15', 2, 'R9301')
        WHERE rank = 2 AND transno = 'T9300001' AND total_amount = 10.50
    )
    AND NOT EXISTS (
        SELECT 1 FROM public.report_top_sales('2099-05-01', '2099-06-15', 100, 'R9301')
        WHERE transno IN ('T9300005', 'T9300007')
    ),
    'Top Sales includes the end-date row and excludes future and soft-deleted sales.'
);
SELECT pg_temp.check_report(
    21,
    'Top Sales includes empty active sales as zero',
    EXISTS (
        SELECT 1 FROM public.report_top_sales('2099-05-15', '2099-06-10', 100, 'R9302')
        WHERE transno = 'T9300008' AND total_amount = 0.00
    ),
    'The empty active sale is represented as 0.00 from the transaction-total view.'
);
DO $$
DECLARE
    top_n_rejected boolean := false;
    range_rejected boolean := false;
BEGIN
    BEGIN
        PERFORM 1 FROM public.report_top_sales('2099-05-01', '2099-06-15', 101, 'R9301');
    EXCEPTION WHEN invalid_parameter_value THEN
        top_n_rejected := true;
    END;
    BEGIN
        PERFORM 1 FROM public.report_top_customers('2099-06-15', '2099-05-01', 10, 'R9301');
    EXCEPTION WHEN invalid_parameter_value THEN
        range_rejected := true;
    END;
    PERFORM pg_temp.check_report(
        22,
        'Top N and reversed date range inputs are rejected',
        top_n_rejected AND range_rejected,
        'Top N must be 1..100 and date start must not exceed date end.'
    );
END
$$;
DO $$
DECLARE
    customer_rejected boolean := false;
    product_rejected boolean := false;
    sale_rejected boolean := false;
BEGIN
    BEGIN
        PERFORM 1 FROM public.report_top_customers('2099-06-10', '2099-06-15', 100, 'R9303');
    EXCEPTION WHEN check_violation THEN
        customer_rejected := true;
    END;
    BEGIN
        PERFORM 1 FROM public.report_top_products('2099-06-10', '2099-06-15', 100, 'R9303');
    EXCEPTION WHEN check_violation THEN
        product_rejected := true;
    END;
    BEGIN
        PERFORM 1 FROM public.report_top_sales('2099-06-10', '2099-06-15', 100, 'R9303');
    EXCEPTION WHEN check_violation THEN
        sale_rejected := true;
    END;
    PERFORM pg_temp.check_report(
        23,
        'Top reports fail closed on missing price or NULL quantity',
        customer_rejected AND product_rejected AND sale_rejected,
        'Incomplete active transactions never produce partial or zero top-report totals.'
    );
END
$$;
RESET ROLE;

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000086","email":"s4-report-top-sales@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_report(
    24,
    'top_sales right authorizes only Top Sales',
    EXISTS (
        SELECT 1 FROM public.report_top_sales('2099-05-01', '2099-06-15', 1, 'R9301')
        WHERE transno = 'T9300002'
    ),
    'The Top Sales report right allows the matching query.'
);
DO $$
DECLARE denied boolean := false;
BEGIN
    BEGIN
        PERFORM 1 FROM public.report_top_customers('2099-05-01', '2099-06-15', 1, 'R9301');
    EXCEPTION WHEN insufficient_privilege THEN
        denied := true;
    END;
    PERFORM pg_temp.check_report(
        25,
        'top_sales right does not authorize Top Customers',
        denied,
        'Each report function enforces its own report right.'
    );
END
$$;
RESET ROLE;

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000087","email":"s4-report-no-right@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $$
DECLARE denied boolean := false;
BEGIN
    BEGIN
        PERFORM 1 FROM public.report_product_master_list('2099-06-01');
    EXCEPTION WHEN insufficient_privilege THEN
        denied := true;
    END;
    PERFORM pg_temp.check_report(
        26,
        'A user without the report right cannot execute a report',
        denied,
        'Function execute permission is not report authorization.'
    );
END
$$;
RESET ROLE;

SET LOCAL request.jwt.claims =
    '{"sub":"eeeeeeee-0000-4000-8000-000000000088","email":"s4-report-blocked@hope.example","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $$
DECLARE denied boolean := false;
BEGIN
    BEGIN
        PERFORM 1 FROM public.report_top_sales('2099-05-01', '2099-06-15', 1, 'R9301');
    EXCEPTION WHEN insufficient_privilege THEN
        denied := true;
    END;
    PERFORM pg_temp.check_report(
        27,
        'A blocked user with a report grant is denied',
        denied,
        'Blocked or inactive users must fail the effective-right check.'
    );
END
$$;
RESET ROLE;

SELECT pg_temp.check_report(
    28,
    'Report rights are provisioned without changing role defaults or user grants',
    (
        SELECT count(*) = 7
        FROM public.rights_catalog AS rc
        JOIN public.module AS m USING (module_id)
        WHERE m.module_code = 'reports'
          AND rc.is_active
          AND rc.right_code IN (
              'top_customers', 'product_master_list', 'top_products',
              'active_employees', 'all_employees', 'employee_job_history', 'top_sales'
          )
    )
    AND (
        SELECT count(*) = 7
        FROM public.role_permission AS rp
        JOIN public.app_role AS r USING (role_id)
        JOIN public.rights_catalog AS rc USING (right_id)
        JOIN public.module AS m ON m.module_id = rc.module_id
        WHERE r.role_code = 'superadmin'
          AND m.module_code = 'reports'
          AND rc.is_active
    )
    AND NOT EXISTS (
        SELECT 1
        FROM public.role_permission AS rp
        JOIN public.app_role AS r USING (role_id)
        JOIN public.rights_catalog AS rc USING (right_id)
        JOIN public.module AS m ON m.module_id = rc.module_id
        WHERE r.role_code IN ('admin', 'user')
          AND m.module_code = 'reports'
    )
    AND (
        SELECT count(*) = 7
        FROM public.user_permission AS up
        JOIN public.rights_catalog AS rc USING (right_id)
        JOIN public.module AS m ON m.module_id = rc.module_id
        WHERE up.user_id = 'eeeeeeee-0000-4000-8000-000000000081'
          AND NOT up.is_deleted
          AND m.module_code = 'reports'
    ),
    'Superadmin retains all seven defaults; Admin/User have none, and explicit User grants remain per-user.'
);

SELECT id, name, ok, detail
FROM pg_temp._s4_report_results
ORDER BY id;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_temp._s4_report_results WHERE NOT ok) THEN
        RAISE EXCEPTION 'S4-DBA-03 report regression tests failed.';
    END IF;
END
$$;

ROLLBACK;
