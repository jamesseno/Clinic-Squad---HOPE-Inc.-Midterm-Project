BEGIN;

DROP TABLE IF EXISTS pg_temp._s3_effective_date_results;
CREATE TEMP TABLE pg_temp._s3_effective_date_results (
    id integer PRIMARY KEY,
    name text NOT NULL,
    ok boolean NOT NULL,
    detail text
);

CREATE OR REPLACE FUNCTION pg_temp.check_effective_date(
    p_id integer,
    p_name text,
    p_ok boolean,
    p_detail text
)
RETURNS void
LANGUAGE sql
AS $$
    INSERT INTO pg_temp._s3_effective_date_results (id, name, ok, detail)
    VALUES (p_id, p_name, p_ok, p_detail)
    ON CONFLICT (id) DO UPDATE
       SET name = EXCLUDED.name, ok = EXCLUDED.ok, detail = EXCLUDED.detail;
$$;

CREATE OR REPLACE FUNCTION pg_temp.statement_sqlstate(p_statement text)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
    v_sqlstate text;
BEGIN
    BEGIN
        EXECUTE p_statement;
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
        IF v_sqlstate = '23505' THEN
            RETURN v_sqlstate;
        END IF;
        RAISE;
    END;
    RETURN NULL;
END
$$;

INSERT INTO auth.users (id, email)
VALUES ('88888888-0000-4000-8000-000000000083', 's3-jobhistory-effective@hope.example');
INSERT INTO public.app_user (id, email, first_name, last_name, role_id, account_status, is_blocked)
SELECT '88888888-0000-4000-8000-000000000083', 's3-jobhistory-effective@hope.example',
       'Effective Date', 'Test', role_id, 'active', false
FROM public.app_role
WHERE role_code = 'superadmin';
SET LOCAL request.jwt.claim.sub = '88888888-0000-4000-8000-000000000083';

INSERT INTO public.employee (empno, lastname, firstname, gender, birthdate, hiredate)
VALUES
    ('Z9910', 'Test', 'Effective', 'F', '1990-01-01', CURRENT_DATE - 30),
    ('Z9911', 'Test', 'Transfer', 'F', '1990-01-01', CURRENT_DATE - 30);

INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
VALUES
    ('Z9910', 'PR1', CURRENT_DATE, 40000, 'IT'),
    ('Z9910', 'PR2', CURRENT_DATE - 10, 45000, 'IT');

SELECT pg_temp.check_effective_date(
    1,
    'distinct effective dates allow historical entries to be inserted out of order',
    (
        SELECT count(*) = 2
        FROM public.jobhistory
        WHERE empno = 'Z9910'
          AND NOT is_deleted
    ),
    'Both dates should remain representable regardless of insertion order.'
);

DO $$
DECLARE
    v_sqlstate text;
BEGIN
    v_sqlstate := pg_temp.statement_sqlstate(
        $sql$INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
             VALUES ('Z9910', 'ANYS', CURRENT_DATE, 50000, 'ACT')$sql$
    );
    PERFORM pg_temp.check_effective_date(
        2,
        'same employee and effective date is unique across departments',
        v_sqlstate = '23505',
        pg_catalog.format('duplicate insert returned SQLSTATE %s', COALESCE(v_sqlstate, 'success'))
    );
END
$$;

WITH deleted AS (
    UPDATE public.jobhistory
    SET is_deleted = true
    WHERE empno = 'Z9910' AND jobcode = 'PR1' AND effdate = CURRENT_DATE
    RETURNING true
)
SELECT pg_temp.check_effective_date(
    3,
    'a soft-deleted row can be replaced on the same effective date',
    EXISTS (SELECT 1 FROM deleted),
    'The existing active row is soft-deleted before its replacement is inserted.'
);

INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
VALUES ('Z9910', 'ANYS', CURRENT_DATE, 50000, 'ACT');

SELECT pg_temp.check_effective_date(
    4,
    'replacement row is active while the original remains retained as deleted',
    (SELECT is_deleted FROM public.jobhistory WHERE empno = 'Z9910' AND jobcode = 'PR1' AND effdate = CURRENT_DATE)
    AND (SELECT NOT is_deleted FROM public.jobhistory WHERE empno = 'Z9910' AND jobcode = 'ANYS' AND effdate = CURRENT_DATE)
    AND (SELECT count(*) = 1 FROM public.jobhistory WHERE empno = 'Z9910' AND effdate = CURRENT_DATE AND NOT is_deleted),
    'Soft delete preserves the old row and allows exactly one active replacement.'
);

DO $$
DECLARE
    v_sqlstate text;
BEGIN
    v_sqlstate := pg_temp.statement_sqlstate(
        $sql$UPDATE public.jobhistory SET is_deleted = false
             WHERE empno = 'Z9910' AND jobcode = 'PR1' AND effdate = CURRENT_DATE$sql$
    );
    PERFORM pg_temp.check_effective_date(
        5,
        'restore is rejected while a replacement is active',
        v_sqlstate = '23505',
        pg_catalog.format('restore returned SQLSTATE %s', COALESCE(v_sqlstate, 'success'))
    );
END
$$;

SELECT pg_temp.check_effective_date(
    6,
    'failed restore leaves the original deleted and replacement active',
    (SELECT is_deleted FROM public.jobhistory WHERE empno = 'Z9910' AND jobcode = 'PR1' AND effdate = CURRENT_DATE)
    AND (SELECT NOT is_deleted FROM public.jobhistory WHERE empno = 'Z9910' AND jobcode = 'ANYS' AND effdate = CURRENT_DATE),
    'A rejected restore does not change either row.'
);

UPDATE public.jobhistory
SET is_deleted = true
WHERE empno = 'Z9910' AND jobcode = 'ANYS' AND effdate = CURRENT_DATE;
UPDATE public.jobhistory
SET is_deleted = false
WHERE empno = 'Z9910' AND jobcode = 'PR1' AND effdate = CURRENT_DATE;

SELECT pg_temp.check_effective_date(
    7,
    'restore succeeds after the replacement is soft-deleted',
    (SELECT NOT is_deleted FROM public.jobhistory WHERE empno = 'Z9910' AND jobcode = 'PR1' AND effdate = CURRENT_DATE)
    AND (SELECT is_deleted FROM public.jobhistory WHERE empno = 'Z9910' AND jobcode = 'ANYS' AND effdate = CURRENT_DATE),
    'A retained row can be restored once no active row conflicts with its date.'
);

INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
VALUES
    ('Z9911', 'PR1', CURRENT_DATE - 20, 40000, 'IT'),
    ('Z9911', 'PR2', CURRENT_DATE - 10, 45000, 'ACT');

SELECT pg_temp.check_effective_date(
    8,
    'a transfer to a distinct department on a distinct effective date is retained',
    (
        SELECT count(*) = 2
           AND count(DISTINCT deptcode) = 2
           AND min(effdate) = CURRENT_DATE - 20
           AND max(effdate) = CURRENT_DATE - 10
        FROM public.jobhistory
        WHERE empno = 'Z9911' AND NOT is_deleted
    ),
    'The employee has an IT history row followed by a later ACT transfer row.'
);

DO $$
DECLARE
    v_sqlstate text;
BEGIN
    v_sqlstate := pg_temp.statement_sqlstate(
        $sql$INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode)
             VALUES ('Z9911', 'ANYS', CURRENT_DATE - 10, 50000, 'IT')$sql$
    );
    PERFORM pg_temp.check_effective_date(
        9,
        'a same-date department change cannot create a second active row',
        v_sqlstate = '23505',
        pg_catalog.format('same-date transfer returned SQLSTATE %s', COALESCE(v_sqlstate, 'success'))
    );
END
$$;

SELECT pg_temp.check_effective_date(
    10,
    'rejected same-date transfer does not persist',
    (
        SELECT count(*) = 0
        FROM public.jobhistory
        WHERE empno = 'Z9911'
          AND jobcode = 'ANYS'
          AND effdate = CURRENT_DATE - 10
          AND NOT is_deleted
    ),
    'The active transfer row remains the only row at its effective date.'
);

SELECT id, name, ok, detail
FROM pg_temp._s3_effective_date_results
ORDER BY id;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_temp._s3_effective_date_results
        WHERE NOT ok
    ) THEN
        RAISE EXCEPTION 'Sprint 3 job-history effective-date tests failed.';
    END IF;
END
$$;

ROLLBACK;
