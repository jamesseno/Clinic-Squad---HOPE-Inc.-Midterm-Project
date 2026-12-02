#!/usr/bin/env python3
"""Concurrency and authorization regressions for a disposable local database.

Set PGHOST, PGPORT, PGUSER, and PGDATABASE to a freshly migrated test database.
The name must end in _child_race_test and the database comment must be
"Disposable S4-DBA-06 child-check race database". Run as its owner/superuser;
the fixtures remain in the database, so discard it after the test.

Parent soft-deletes require READ COMMITTED. Repeatable-read and serializable
transactions fail closed because their snapshots can miss a child committed
after the snapshot was taken.
"""

import os
import shutil
import subprocess
import sys
import time


PSQL = shutil.which("psql")
DATABASE_COMMENT = "Disposable S4-DBA-06 child-check race database"
ADMIN_CLAIMS = (
    '{"sub":"dddddddd-0000-4000-8000-000000000001",'
    '"email":"s2-admin@hope.example","role":"authenticated"}'
)
USER_CLAIMS = (
    '{"sub":"dddddddd-0000-4000-8000-000000000002",'
    '"email":"s2-user@hope.example","role":"authenticated"}'
)


def fail(message):
    raise RuntimeError(message)


def psql(sql, app="child-race-test"):
    env = os.environ.copy()
    env["PGAPPNAME"] = app
    result = subprocess.run(
        [PSQL, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", sql],
        env=env,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=15,
    )
    if result.returncode:
        fail(result.stderr.strip() or f"psql exited {result.returncode}")
    return result.stdout.strip()


def psql_process(app, sql=None):
    env = os.environ.copy()
    env["PGAPPNAME"] = app
    command = [PSQL, "-X", "-qAt", "-v", "ON_ERROR_STOP=1"]
    if sql is not None:
        command.extend(["-c", sql])
        stdin = subprocess.DEVNULL
    else:
        stdin = subprocess.PIPE
    return subprocess.Popen(
        command,
        env=env,
        stdin=stdin,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        bufsize=1,
    )


def wait_for(sql, predicate, process, what, timeout=10):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if process.poll() is not None:
            out, err = process.communicate()
            fail(f"{what}: psql exited {process.returncode}: {(err or out).strip()}")
        value = psql(sql, app="child-race-monitor")
        if value and predicate(value):
            return value
        time.sleep(0.02)
    fail(f"timed out waiting for {what}")


def start_coordinator(lock_key):
    first, second = lock_key
    coordinator = psql_process("child-race-coordinator")
    coordinator.stdin.write(f"SELECT pg_advisory_lock({first}, {second});\n")
    coordinator.stdin.flush()
    wait_for(
        f"SELECT NOT pg_try_advisory_lock({first}, {second})",
        lambda value: value == "t",
        coordinator,
        "coordinator advisory lock",
    )
    return coordinator


def release_coordinator(coordinator, lock_key):
    first, second = lock_key
    if coordinator.poll() is None:
        if coordinator.stdin and not coordinator.stdin.closed:
            coordinator.stdin.write(f"SELECT pg_advisory_unlock({first}, {second});\n\\q\n")
            coordinator.stdin.flush()
        coordinator.communicate(timeout=10)


def admin_parent_sql(update_sql, lock_key):
    first, second = lock_key
    return (
        "BEGIN ISOLATION LEVEL READ COMMITTED; "
        f"SET LOCAL request.jwt.claims = '{ADMIN_CLAIMS}'; "
        f"{update_sql}; "
        f"SELECT pg_advisory_lock({first}, {second}); "
        "COMMIT;"
    )


def admin_child_sql(insert_sql):
    return (
        "BEGIN ISOLATION LEVEL READ COMMITTED; "
        f"SET LOCAL request.jwt.claims = '{ADMIN_CLAIMS}'; "
        f"{insert_sql}; "
        "COMMIT;"
    )


def exercise_parent_first(label, update_sql, child_sql, lock_key, postcondition):
    exercise_parent_transition(
        label,
        admin_parent_sql(update_sql, lock_key),
        child_sql,
        lock_key,
        postcondition,
    )


def exercise_parent_transition(label, parent_sql, child_sql, lock_key, postcondition):
    coordinator = start_coordinator(lock_key)
    parent = None
    child = None
    try:
        parent_app = f"child-race-parent-{label}"
        parent = psql_process(parent_app, parent_sql)
        parent_row = wait_for(
            "SELECT pid::text || '|' || coalesce(wait_event_type, '') || '|' || "
            "coalesce(wait_event, '') FROM pg_stat_activity "
            f"WHERE application_name = '{parent_app}' AND state = 'active'",
            lambda value: value.split("|")[1:] == ["Lock", "advisory"],
            parent,
            "parent soft-delete check to finish",
        )
        parent_pid = parent_row.split("|", 1)[0]

        child_app = f"child-race-child-{label}"
        child = psql_process(child_app, child_sql)
        wait_for(
            "SELECT array_to_string(pg_blocking_pids(pid), ',') || '|' || "
            "coalesce(wait_event_type, '') FROM pg_stat_activity "
            f"WHERE application_name = '{child_app}' AND state = 'active'",
            lambda value: parent_pid in value.split("|")[0].split(",")
            and value.split("|")[1] == "Lock",
            child,
            "child write to wait on the parent row lock",
        )

        release_coordinator(coordinator, lock_key)
        parent_out, parent_err = parent.communicate(timeout=10)
        if parent.returncode:
            fail(f"{label}: parent transaction failed: {(parent_err or parent_out).strip()}")

        _, child_err = child.communicate(timeout=10)
        if child.returncode == 0:
            fail(f"{label}: child write succeeded after parent soft-delete")
        if "soft-deleted parent" not in child_err:
            fail(f"{label}: child failed unexpectedly: {child_err.strip()}")
        if psql(postcondition) != "t":
            fail(f"{label}: parent/child postcondition failed")
        print(f"PASS: {label} child waited for parent soft-delete and was rejected")
    finally:
        release_coordinator(coordinator, lock_key)
        for process in (parent, child):
            if process is not None and process.poll() is None:
                process.communicate(timeout=10)


def exercise_parent_fk_path(label, parent_sql, child_write, lock_key, postcondition):
    coordinator = start_coordinator(lock_key)
    parent = None
    child = None
    try:
        parent_app = f"child-race-parent-{label}"
        parent = psql_process(parent_app, admin_parent_sql(parent_sql, lock_key))
        parent_row = wait_for(
            "SELECT pid::text || '|' || coalesce(wait_event_type, '') || '|' || "
            "coalesce(wait_event, '') FROM pg_stat_activity "
            f"WHERE application_name = '{parent_app}' AND state = 'active'",
            lambda value: value.split("|")[1:] == ["Lock", "advisory"],
            parent,
            "parent create/rekey to reach the uncommitted barrier",
        )
        parent_pid = parent_row.split("|", 1)[0]

        child_app = f"child-race-child-{label}"
        child_sql = (
            "BEGIN ISOLATION LEVEL READ COMMITTED; "
            f"SET LOCAL request.jwt.claims = '{ADMIN_CLAIMS}'; "
            "DO $$ "
            "DECLARE v_state text; v_constraint text; v_message text; "
            "BEGIN "
            "  BEGIN "
            f"    {child_write}; "
            "  EXCEPTION WHEN OTHERS THEN "
            "    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, "
            "                            v_constraint = CONSTRAINT_NAME, "
            "                            v_message = MESSAGE_TEXT; "
            "    IF (v_state = '23503' AND v_constraint = 'jobhistory_empno_fkey') "
            "       OR (v_state = '23514' AND v_message LIKE '%soft-deleted parent%') THEN "
            "      RAISE NOTICE 'PASS: reference rejected with SQLSTATE %', v_state; "
            "      RETURN; "
            "    END IF; "
            "    RAISE; "
            "  END; "
            "  RAISE EXCEPTION 'active child unexpectedly referenced a deleted parent'; "
            "END $$; "
            "COMMIT;"
        )
        child = psql_process(child_app, child_sql)

        deadline = time.monotonic() + 10
        blocked = False
        child_output = ""
        while time.monotonic() < deadline:
            if child.poll() is not None:
                child_out, child_err = child.communicate()
                child_output = (child_out or "") + (child_err or "")
                marker = "PASS: reference rejected with SQLSTATE "
                if child.returncode or marker not in child_output:
                    fail(f"{label}: child did not fail through the expected FK/parent guard: {child_output.strip()}")
                child_state = child_output.split(marker, 1)[1].splitlines()[0].strip()
                break
            value = psql(
                "SELECT array_to_string(pg_blocking_pids(pid), ',') || '|' || "
                "coalesce(wait_event_type, '') FROM pg_stat_activity "
                f"WHERE application_name = '{child_app}' AND state = 'active'",
                app="child-race-monitor",
            )
            if value and parent_pid in value.split("|")[0].split(",") and value.split("|")[1] == "Lock":
                blocked = True
                break
            time.sleep(0.02)
        else:
            fail(f"{label}: child neither failed nor waited on the uncommitted parent")

        release_coordinator(coordinator, lock_key)
        parent_out, parent_err = parent.communicate(timeout=10)
        if parent.returncode:
            fail(f"{label}: parent create/rekey failed: {(parent_err or parent_out).strip()}")
        if blocked:
            child_out, child_err = child.communicate(timeout=10)
            child_output = (child_out or "") + (child_err or "")
            marker = "PASS: reference rejected with SQLSTATE "
            if child.returncode or marker not in child_output:
                fail(f"{label}: waiting child was not safely rejected: {child_output.strip()}")
            child_state = child_output.split(marker, 1)[1].splitlines()[0].strip()
        if psql(postcondition) != "t":
            fail(f"{label}: deleted parent has an active child")
        print(f"PASS: {label} reference rejected with SQLSTATE {child_state}; no active child")
    finally:
        release_coordinator(coordinator, lock_key)
        for process in (parent, child):
            if process is not None and process.poll() is None:
                process.communicate(timeout=10)


def exercise_child_first():
    lock_key = (73192, 1)
    coordinator = start_coordinator(lock_key)
    child = None
    parent = None
    try:
        child_app = "child-race-child-first"
        child_sql = (
            "BEGIN ISOLATION LEVEL READ COMMITTED; "
            f"SET LOCAL request.jwt.claims = '{ADMIN_CLAIMS}'; "
            "INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode) "
            "VALUES ('RX108', 'RJ01', '2026-12-12', 1500, 'RD2'); "
            f"SELECT pg_advisory_lock({lock_key[0]}, {lock_key[1]}); "
            "COMMIT;"
        )
        child = psql_process(child_app, child_sql)
        wait_for(
            "SELECT pid::text || '|' || coalesce(wait_event_type, '') || '|' || "
            "coalesce(wait_event, '') FROM pg_stat_activity "
            f"WHERE application_name = '{child_app}' AND state = 'active'",
            lambda value: value.split("|")[1:] == ["Lock", "advisory"],
            child,
            "child-first insert to hold the parent lock",
        )
        child_pid = psql(
            "SELECT pid::text FROM pg_stat_activity "
            f"WHERE application_name = '{child_app}' AND state = 'active'"
        )

        parent_app = "child-race-parent-child-first"
        parent = psql_process(
            parent_app,
            "BEGIN ISOLATION LEVEL READ COMMITTED; "
            f"SET LOCAL request.jwt.claims = '{ADMIN_CLAIMS}'; "
            "UPDATE public.employee SET is_deleted = true WHERE empno = 'RX108'; "
            "COMMIT;",
        )
        wait_for(
            "SELECT array_to_string(pg_blocking_pids(pid), ',') || '|' || "
            "coalesce(wait_event_type, '') FROM pg_stat_activity "
            f"WHERE application_name = '{parent_app}' AND state = 'active'",
            lambda value: child_pid in value.split("|")[0].split(",")
            and value.split("|")[1] == "Lock",
            parent,
            "parent soft-delete to wait on child-first parent lock",
        )

        release_coordinator(coordinator, lock_key)
        child_out, child_err = child.communicate(timeout=10)
        if child.returncode:
            fail(f"child-first insert failed: {(child_err or child_out).strip()}")
        _, parent_err = parent.communicate(timeout=10)
        if parent.returncode == 0 or "active related records still exist" not in parent_err:
            fail(f"child-first parent soft-delete was not rejected: {parent_err.strip()}")
        state = psql(
            "SELECT NOT (SELECT is_deleted FROM public.employee WHERE empno = 'RX108') "
            "AND EXISTS (SELECT 1 FROM public.jobhistory WHERE empno = 'RX108' AND NOT is_deleted)"
        )
        if state != "t":
            fail("child-first parent/child postcondition failed")
        print("PASS: child-first insert committed; parent soft-delete was rejected")
    finally:
        release_coordinator(coordinator, lock_key)
        for process in (child, parent):
            if process is not None and process.poll() is None:
                process.communicate(timeout=10)


def exercise_repeatable_read_stale_snapshot():
    lock_key = (73192, 2)
    coordinator = start_coordinator(lock_key)
    parent = None
    child = None
    try:
        parent_sql = (
            "BEGIN ISOLATION LEVEL REPEATABLE READ; "
            f"SET LOCAL request.jwt.claims = '{ADMIN_CLAIMS}'; "
            "SELECT count(*) FROM public.jobhistory "
            "WHERE empno = 'RX105' AND NOT is_deleted; "
            f"SELECT pg_advisory_lock({lock_key[0]}, {lock_key[1]}); "
            "DO $$ "
            "DECLARE v_state text; v_message text; "
            "BEGIN "
            "  BEGIN "
            "    UPDATE public.employee SET is_deleted = true WHERE empno = 'RX105'; "
            "  EXCEPTION WHEN OTHERS THEN "
            "    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, "
            "                            v_message = MESSAGE_TEXT; "
            "    IF v_state <> '0A000' OR v_message NOT LIKE '%requires READ COMMITTED%' THEN "
            "      RAISE EXCEPTION 'unexpected parent soft-delete failure: % %', v_state, v_message; "
            "    END IF; "
            "    RETURN; "
            "  END; "
            "  RAISE EXCEPTION 'repeatable-read parent soft-delete unexpectedly succeeded'; "
            "END $$; "
            "SELECT 'PASS: repeatable-read parent soft-delete rejected'; "
            "COMMIT;"
        )
        parent_app = "child-race-parent-repeatable-read"
        parent = psql_process(parent_app, parent_sql)
        wait_for(
            "SELECT pid::text || '|' || coalesce(wait_event_type, '') || '|' || "
            "coalesce(wait_event, '') FROM pg_stat_activity "
            f"WHERE application_name = '{parent_app}' AND state = 'active'",
            lambda value: value.split("|")[1:] == ["Lock", "advisory"],
            parent,
            "repeatable-read parent snapshot to be established",
        )

        child_sql = admin_child_sql(
            "INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode) "
            "VALUES ('RX105', 'RJ01', '2026-12-11', 1400, 'RD2')"
        )
        child = psql_process("child-race-repeatable-read-child", child_sql)
        child_out, child_err = child.communicate(timeout=10)
        if child.returncode:
            fail(f"concurrent child insert failed: {(child_err or child_out).strip()}")

        release_coordinator(coordinator, lock_key)
        parent_out, parent_err = parent.communicate(timeout=10)
        if parent.returncode:
            fail(f"repeatable-read guard failed: {(parent_err or parent_out).strip()}")
        if "PASS: repeatable-read parent soft-delete rejected" not in parent_out:
            fail("repeatable-read transaction did not report the expected rejection")
        state = psql(
            "SELECT NOT (SELECT is_deleted FROM public.employee WHERE empno = 'RX105') "
            "AND EXISTS (SELECT 1 FROM public.jobhistory "
            "WHERE empno = 'RX105' AND effdate = '2026-12-11' AND NOT is_deleted)"
        )
        if state != "t":
            fail("repeatable-read parent/child postcondition failed")
        print("PASS: stale-snapshot REPEATABLE READ soft-delete failed with SQLSTATE 0A000")
    finally:
        release_coordinator(coordinator, lock_key)
        for process in (parent, child):
            if process is not None and process.poll() is None:
                process.communicate(timeout=10)


def exercise_mixed_child_writes():
    lock_key = (73195, 1)
    coordinator = start_coordinator(lock_key)
    sales_first = None
    history_first = None
    try:
        sales_first = psql_process("mixed-lock-sales-first")
        sales_first.stdin.write(
            "BEGIN; "
            f"SET LOCAL request.jwt.claims = '{ADMIN_CLAIMS}'; "
            "SET LOCAL ROLE authenticated; "
            "INSERT INTO public.sales (transno, salesdate, custno, empno) "
            "VALUES ('RS000106', '2026-12-02', 'RC102', 'RX117'); "
            "SELECT 'SALES_PARENT_LOCKS_HELD';\n"
        )
        sales_first.stdin.flush()
        sales_row = wait_for(
            "SELECT pid::text FROM pg_stat_activity "
            "WHERE application_name = 'mixed-lock-sales-first' "
            "AND state = 'idle in transaction'",
            bool,
            sales_first,
            "sales-first transaction to hold its parent locks",
        )
        sales_pid = sales_row.split("|", 1)[0]
        coordinator_pid = psql(
            "SELECT pid::text FROM pg_stat_activity "
            "WHERE application_name = 'child-race-coordinator'"
        )

        history_first = psql_process("mixed-lock-history-first")
        history_first.stdin.write(
            "BEGIN; "
            f"SET LOCAL request.jwt.claims = '{ADMIN_CLAIMS}'; "
            "SET LOCAL ROLE authenticated; "
            "INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode) "
            "VALUES ('RX117', 'RJ01', '2026-12-23', 1400, 'RD2'); "
            "SELECT 'HISTORY_PARENT_LOCKS_HELD'; "
            f"SELECT pg_advisory_lock({lock_key[0]}, {lock_key[1]}); "
            "SELECT 'HISTORY_READY_TO_COMMIT'; COMMIT; \\q\n"
        )
        history_first.stdin.flush()

        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            if history_first.poll() is not None:
                out, err = history_first.communicate()
                fail(f"history-first transaction exited early: {(err or out).strip()}")
            state = psql(
                "SELECT array_to_string(pg_blocking_pids(pid), ',') || '|' || "
                "coalesce(wait_event_type, '') || '|' || coalesce(wait_event, '') "
                "FROM pg_stat_activity "
                "WHERE application_name = 'mixed-lock-history-first' AND state = 'active'"
            )
            if state:
                blockers, wait_type, wait_event = state.split("|", 2)
                if wait_event == 'advisory' and coordinator_pid in blockers.split(','):
                    break
                if wait_type == 'Lock' and sales_pid in blockers.split(','):
                    fail("job-history write blocks behind a sale's employee lock; mixed writes can deadlock")
            time.sleep(0.02)
        else:
            fail("history-first transaction did not reach the commit barrier")

        sales_first.stdin.write(
            "INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode) "
            "VALUES ('RX117', 'RJ01', '2026-12-24', 1500, 'RD2'); "
            "SELECT 'SALES_DONE'; COMMIT; \\q\n"
        )
        sales_first.stdin.flush()
        sales_out, sales_err = sales_first.communicate(timeout=10)
        if sales_first.returncode or "SALES_DONE" not in sales_out:
            fail(f"sales-first mixed write failed: {(sales_err or sales_out).strip()}")

        release_coordinator(coordinator, lock_key)
        history_out, history_err = history_first.communicate(timeout=10)
        if history_first.returncode or "HISTORY_READY_TO_COMMIT" not in history_out:
            fail(f"history-first mixed write failed: {(history_err or history_out).strip()}")

        if psql(
            "SELECT EXISTS (SELECT 1 FROM public.sales WHERE transno = 'RS000106') "
            "AND (SELECT count(*) = 2 FROM public.jobhistory "
            "WHERE empno = 'RX117' AND jobcode = 'RJ01' "
            "AND effdate IN ('2026-12-23', '2026-12-24') AND NOT is_deleted)"
        ) != "t":
            fail("mixed child-write postcondition failed")
        print("PASS: mixed Sales and Job History transactions commit without a lock-order deadlock")
    finally:
        release_coordinator(coordinator, lock_key)
        for process in (sales_first, history_first):
            if process is not None and process.poll() is None:
                process.terminate()
                process.communicate(timeout=10)


def check_reparenting():
    sql = (
        "BEGIN ISOLATION LEVEL READ COMMITTED; "
        f"SET LOCAL request.jwt.claims = '{ADMIN_CLAIMS}'; "
        "SET LOCAL ROLE authenticated; "
        "DO $$ "
        "DECLARE v_state text; v_message text; v_rejected boolean := false; "
        "BEGIN "
        "  BEGIN "
        "    UPDATE public.jobhistory SET empno = 'RX106' "
        "    WHERE empno = 'RX105' AND jobcode = 'RJ01' AND effdate = '2026-12-11'; "
        "  EXCEPTION WHEN OTHERS THEN "
        "    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, "
        "                            v_message = MESSAGE_TEXT; "
        "    IF v_state <> '23514' OR v_message NOT LIKE '%soft-deleted parent%' THEN "
        "      RAISE EXCEPTION 'unexpected inactive-parent reparent failure: % %', v_state, v_message; "
        "    END IF; "
        "    v_rejected := true; "
        "  END; "
        "  IF NOT v_rejected THEN "
        "    RAISE EXCEPTION 'reparent to soft-deleted employee unexpectedly succeeded'; "
        "  END IF; "
        "END $$; "
        "UPDATE public.jobhistory SET empno = 'RX107' "
        "WHERE empno = 'RX105' AND jobcode = 'RJ01' AND effdate = '2026-12-11'; "
        "COMMIT;"
    )
    psql(sql, app="child-race-reparent")
    if psql(
        "SELECT EXISTS (SELECT 1 FROM public.jobhistory "
        "WHERE empno = 'RX107' AND jobcode = 'RJ01' "
        "AND effdate = '2026-12-11' AND NOT is_deleted) "
        "AND NOT EXISTS (SELECT 1 FROM public.jobhistory "
        "WHERE empno = 'RX106' AND jobcode = 'RJ01' AND effdate = '2026-12-11')"
    ) != "t":
        fail("reparenting postcondition failed")
    print("PASS: reparent to deleted parent rejected; reparent to active parent allowed")


def check_pricehist_authorization_order():
    sql = (
        "BEGIN ISOLATION LEVEL READ COMMITTED; "
        f"SET LOCAL request.jwt.claims = '{USER_CLAIMS}'; "
        "SET LOCAL ROLE authenticated; "
        "DO $$ "
        "DECLARE v_product text; v_state text; v_message text; v_denied boolean; "
        "BEGIN "
        "  FOREACH v_product IN ARRAY ARRAY['QAA001', 'QAD001'] LOOP "
        "    v_denied := false; "
        "    BEGIN "
        "      INSERT INTO public.pricehist (prodcode, effdate, unitprice) "
        "      VALUES (v_product, '2026-12-20', 1.00); "
        "    EXCEPTION WHEN OTHERS THEN "
        "      GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, "
        "                              v_message = MESSAGE_TEXT; "
        "      v_denied := true; "
        "      IF v_state <> '42501' "
        "         OR v_message <> 'You do not have permission to add this record.' THEN "
        "        RAISE EXCEPTION 'unexpected price-history denial for %: % %', "
        "                        v_product, v_state, v_message; "
        "      END IF; "
        "    END; "
        "    IF NOT v_denied THEN "
        "      RAISE EXCEPTION 'price-history insert unexpectedly succeeded for %', v_product; "
        "    END IF; "
        "  END LOOP; "
        "END $$; "
        "RESET ROLE; "
        "SELECT 'PASS: unauthorized pricehist inserts return the same 42501 for active/deleted products'; "
        "ROLLBACK;"
    )
    output = psql(sql, app="child-race-auth-order")
    if "PASS: unauthorized pricehist inserts return the same 42501" not in output:
        fail("price-history authorization-order test did not report PASS")
    print(output)


def setup_fixtures():
    fixtures_exist = psql(
        "SELECT "
        "EXISTS (SELECT 1 FROM public.employee WHERE empno BETWEEN 'RX101' AND 'RX120') "
        "OR EXISTS (SELECT 1 FROM public.department WHERE deptcode IN ('RD1', 'RD2')) "
        "OR EXISTS (SELECT 1 FROM public.job WHERE jobcode LIKE 'RJ0%') "
        "OR EXISTS (SELECT 1 FROM public.customer WHERE custno LIKE 'RC10%') "
        "OR EXISTS (SELECT 1 FROM public.product WHERE prodcode IN "
        "('RP0001', 'RP0002', 'RP0003', 'QAA001', 'QAD001')) "
        "OR EXISTS (SELECT 1 FROM public.sales WHERE transno BETWEEN 'RS000101' AND 'RS000105') "
        "OR EXISTS (SELECT 1 FROM auth.users WHERE id IN "
        "('dddddddd-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000002'))"
    )
    if fixtures_exist != "f":
        fail("fixture keys already exist; create a fresh disposable test database")

    psql(
        "BEGIN; "
        "INSERT INTO auth.users (id, email) VALUES "
        "('dddddddd-0000-4000-8000-000000000001', 's2-admin@hope.example'), "
        "('dddddddd-0000-4000-8000-000000000002', 's2-user@hope.example'); "
        "INSERT INTO public.app_user "
        "(id, email, first_name, last_name, role_id, account_status, is_blocked) "
        "SELECT v.id, v.email, v.first_name, v.last_name, r.role_id, 'active', false "
        "FROM (VALUES "
        "('dddddddd-0000-4000-8000-000000000001'::uuid, 's2-admin@hope.example', "
        "'Sprint', 'Admin', 'admin'), "
        "('dddddddd-0000-4000-8000-000000000002'::uuid, 's2-user@hope.example', "
        "'Sprint', 'User', 'user')) AS v(id, email, first_name, last_name, role_code) "
        "JOIN public.app_role AS r ON r.role_code = v.role_code; "
        f"SET LOCAL request.jwt.claims = '{ADMIN_CLAIMS}'; "
        "INSERT INTO public.employee (empno, lastname, firstname) VALUES "
        "('RX101', 'Race', 'Employee 101'), ('RX102', 'Race', 'Employee 102'), "
        "('RX103', 'Race', 'Employee 103'), ('RX104', 'Race', 'Employee 104'), "
        "('RX105', 'Race', 'Employee 105'), ('RX106', 'Race', 'Employee 106'), "
        "('RX107', 'Race', 'Employee 107'), ('RX108', 'Race', 'Employee 108'), "
        "('RX109', 'Race', 'Employee 109'), "
        "('RX110', 'Race', 'Employee 110'), ('RX111', 'Race', 'Employee 111'), "
        "('RX112', 'Race', 'Employee 112'), ('RX113', 'Race', 'Employee 113'), "
        "('RX114', 'Race', 'Employee 114'), ('RX115', 'Race', 'Employee 115'), "
        "('RX117', 'Race', 'Employee 117'), "
        "('RX118', 'Race', 'Employee 118'), ('RX119', 'Race', 'Employee 119'); "
        "INSERT INTO public.department (deptcode, deptname) "
        "VALUES ('RD1', 'Race Dept 1'), ('RD2', 'Race Dept 2'); "
        "INSERT INTO public.job (jobcode, jobdesc) VALUES "
        "('RJ01', 'Race Job 1'), ('RJ02', 'Race Job 2'), ('RJ03', 'Race Job 3'); "
        "INSERT INTO public.customer (custno, custname, payterm) VALUES "
        "('RC101', 'Race Customer 1', 'COD'), ('RC102', 'Race Customer 2', 'COD'); "
        "INSERT INTO public.product (prodcode, description, unit) VALUES "
        "('RP0001', 'Race Product 1', 'ea'), ('RP0002', 'Race Product 2', 'ea'), "
        "('RP0003', 'Race Product 3', 'ea'), ('QAA001', 'Active Auth Product', 'ea'), "
        "('QAD001', 'Deleted Auth Product', 'ea'); "
        "UPDATE public.product SET is_deleted = true WHERE prodcode = 'QAD001'; "
        "UPDATE public.employee SET is_deleted = true WHERE empno = 'RX106'; "
        "INSERT INTO public.jobhistory "
        "(empno, jobcode, effdate, salary, deptcode, is_deleted) VALUES "
        "('RX109', 'RJ01', '2026-12-13', 1300, 'RD2', true), "
        "('RX115', 'RJ01', '2026-12-14', 1300, 'RD2', false), "
        "('RX118', 'RJ01', '2026-12-15', 1300, 'RD2', false); "
        "INSERT INTO public.sales (transno, salesdate, custno, empno) VALUES "
        "('RS000102', '2026-12-01', 'RC102', 'RX111'), "
        "('RS000103', '2026-12-01', 'RC102', 'RX112'), "
        "('RS000104', '2026-12-01', 'RC102', 'RX113'); "
        "COMMIT;",
        app="child-race-fixtures",
    )


def main():
    if PSQL is None:
        fail("psql is required")

    target = psql(
        "SELECT current_database() || '|' || "
        "coalesce(inet_server_addr()::text, 'unix') || '|' || "
        "coalesce((SELECT shobj_description(oid, 'pg_database') "
        "FROM pg_database WHERE datname = current_database()), '')"
    )
    database, server, comment = target.split("|", 2)
    if not database.endswith("_child_race_test"):
        fail("refusing to run: database name must end in _child_race_test")
    if server not in ("unix", "127.0.0.1", "::1"):
        fail("refusing to run: database server is not local")
    if comment != DATABASE_COMMENT:
        fail("refusing to run: database lacks the disposable-test comment")

    child_triggers = psql(
        "SELECT count(*) FROM pg_trigger t "
        "JOIN pg_class c ON c.oid = t.tgrelid "
        "JOIN pg_namespace n ON n.oid = c.relnamespace "
        "WHERE n.nspname = 'public' AND NOT t.tgisinternal "
        "AND ((c.relname <> 'pricehist' "
        "AND t.tgname = c.relname || '_biu_parent_check') "
        "OR (c.relname = 'pricehist' "
        "AND t.tgname = 'pricehist_z_parent_integrity_check')) "
        "AND c.relname = ANY (ARRAY['jobhistory', 'sales', 'salesdetail', 'payment', 'pricehist'])"
    )
    if child_triggers != "5":
        fail(f"expected five child-parent guards including ordered pricehist guard, found {child_triggers}")

    isolation_triggers = psql(
        "SELECT count(*) FROM pg_trigger t "
        "JOIN pg_class c ON c.oid = t.tgrelid "
        "JOIN pg_namespace n ON n.oid = c.relnamespace "
        "WHERE n.nspname = 'public' AND NOT t.tgisinternal "
        "AND t.tgname = c.relname || '_zz_parent_delete_isolation_guard' "
        "AND c.relname = ANY (ARRAY['employee', 'department', 'job', 'customer', 'sales', 'product'])"
    )
    if isolation_triggers != "6":
        fail(f"expected six parent-delete isolation guards, found {isolation_triggers}")

    setup_fixtures()

    cases = [
        (
            "jobhistory->employee",
            "UPDATE public.employee SET is_deleted = true WHERE empno = 'RX101'",
            admin_child_sql(
                "INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode) "
                "VALUES ('RX101', 'RJ01', '2026-12-01', 1000, 'RD2')"
            ),
            (73193, 1),
            "SELECT (SELECT is_deleted FROM public.employee WHERE empno = 'RX101') "
            "AND NOT EXISTS (SELECT 1 FROM public.jobhistory "
            "WHERE empno = 'RX101' AND NOT is_deleted)",
        ),
        (
            "jobhistory->department",
            "UPDATE public.department SET is_deleted = true WHERE deptcode = 'RD1'",
            admin_child_sql(
                "INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode) "
                "VALUES ('RX102', 'RJ02', '2026-12-02', 1000, 'RD1')"
            ),
            (73193, 2),
            "SELECT (SELECT is_deleted FROM public.department WHERE deptcode = 'RD1') "
            "AND NOT EXISTS (SELECT 1 FROM public.jobhistory "
            "WHERE deptcode = 'RD1' AND NOT is_deleted)",
        ),
        (
            "jobhistory->job",
            "UPDATE public.job SET is_deleted = true WHERE jobcode = 'RJ03'",
            admin_child_sql(
                "INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode) "
                "VALUES ('RX103', 'RJ03', '2026-12-03', 1000, 'RD2')"
            ),
            (73193, 3),
            "SELECT (SELECT is_deleted FROM public.job WHERE jobcode = 'RJ03') "
            "AND NOT EXISTS (SELECT 1 FROM public.jobhistory "
            "WHERE jobcode = 'RJ03' AND NOT is_deleted)",
        ),
        (
            "sales->customer",
            "UPDATE public.customer SET is_deleted = true WHERE custno = 'RC101'",
            admin_child_sql(
                "INSERT INTO public.sales (transno, salesdate, custno, empno) "
                "VALUES ('RS000101', '2026-12-01', 'RC101', 'RX110')"
            ),
            (73193, 4),
            "SELECT (SELECT is_deleted FROM public.customer WHERE custno = 'RC101') "
            "AND NOT EXISTS (SELECT 1 FROM public.sales "
            "WHERE custno = 'RC101' AND NOT is_deleted)",
        ),
        (
            "sales->employee",
            "UPDATE public.employee SET is_deleted = true WHERE empno = 'RX104'",
            admin_child_sql(
                "INSERT INTO public.sales (transno, salesdate, custno, empno) "
                "VALUES ('RS000105', '2026-12-01', 'RC102', 'RX104')"
            ),
            (73193, 5),
            "SELECT (SELECT is_deleted FROM public.employee WHERE empno = 'RX104') "
            "AND NOT EXISTS (SELECT 1 FROM public.sales "
            "WHERE empno = 'RX104' AND NOT is_deleted)",
        ),
        (
            "salesdetail->sales",
            "UPDATE public.sales SET is_deleted = true WHERE transno = 'RS000102'",
            admin_child_sql(
                "INSERT INTO public.salesdetail (transno, prodcode, quantity) "
                "VALUES ('RS000102', 'RP0001', 1)"
            ),
            (73193, 6),
            "SELECT (SELECT is_deleted FROM public.sales WHERE transno = 'RS000102') "
            "AND NOT EXISTS (SELECT 1 FROM public.salesdetail "
            "WHERE transno = 'RS000102' AND NOT is_deleted)",
        ),
        (
            "salesdetail->product",
            "UPDATE public.product SET is_deleted = true WHERE prodcode = 'RP0002'",
            admin_child_sql(
                "INSERT INTO public.salesdetail (transno, prodcode, quantity) "
                "VALUES ('RS000103', 'RP0002', 1)"
            ),
            (73193, 7),
            "SELECT (SELECT is_deleted FROM public.product WHERE prodcode = 'RP0002') "
            "AND NOT EXISTS (SELECT 1 FROM public.salesdetail "
            "WHERE prodcode = 'RP0002' AND NOT is_deleted)",
        ),
        (
            "payment->sales",
            "UPDATE public.sales SET is_deleted = true WHERE transno = 'RS000104'",
            admin_child_sql(
                "INSERT INTO public.payment (orno, paydate, amount, transno) "
                "VALUES ('RO000101', '2026-12-01', 1, 'RS000104')"
            ),
            (73193, 8),
            "SELECT (SELECT is_deleted FROM public.sales WHERE transno = 'RS000104') "
            "AND NOT EXISTS (SELECT 1 FROM public.payment "
            "WHERE transno = 'RS000104' AND NOT is_deleted)",
        ),
        (
            "pricehist->product",
            "UPDATE public.product SET is_deleted = true WHERE prodcode = 'RP0003'",
            admin_child_sql(
                "INSERT INTO public.pricehist (prodcode, effdate, unitprice) "
                "VALUES ('RP0003', '2026-12-09', 1.00)"
            ),
            (73193, 9),
            "SELECT (SELECT is_deleted FROM public.product WHERE prodcode = 'RP0003') "
            "AND NOT EXISTS (SELECT 1 FROM public.pricehist "
            "WHERE prodcode = 'RP0003' AND NOT is_deleted)",
        ),
    ]
    for case in cases:
        exercise_parent_first(*case)

    exercise_parent_first(
        "jobhistory-restore->employee",
        "UPDATE public.employee SET is_deleted = true WHERE empno = 'RX109'",
        admin_child_sql(
            "UPDATE public.jobhistory SET is_deleted = false "
            "WHERE empno = 'RX109' AND jobcode = 'RJ01' AND effdate = '2026-12-13'"
        ),
        (73194, 1),
        "SELECT (SELECT is_deleted FROM public.employee WHERE empno = 'RX109') "
        "AND (SELECT is_deleted FROM public.jobhistory "
        "WHERE empno = 'RX109' AND jobcode = 'RJ01' AND effdate = '2026-12-13')",
    )
    exercise_parent_first(
        "concurrent-reparent->employee",
        "UPDATE public.employee SET is_deleted = true WHERE empno = 'RX114'",
        admin_child_sql(
            "UPDATE public.jobhistory SET empno = 'RX114' "
            "WHERE empno = 'RX115' AND jobcode = 'RJ01' AND effdate = '2026-12-14'"
        ),
        (73194, 2),
        "SELECT (SELECT is_deleted FROM public.employee WHERE empno = 'RX114') "
        "AND EXISTS (SELECT 1 FROM public.jobhistory "
        "WHERE empno = 'RX115' AND jobcode = 'RJ01' "
        "AND effdate = '2026-12-14' AND NOT is_deleted) "
        "AND NOT EXISTS (SELECT 1 FROM public.jobhistory "
        "WHERE empno = 'RX114' AND jobcode = 'RJ01' AND effdate = '2026-12-14')",
    )
    create_lock = (73194, 3)
    exercise_parent_fk_path(
        "create-deleted-parent->employee",
        "INSERT INTO public.employee (empno, lastname, firstname, is_deleted) "
        "VALUES ('RX116', 'Race', 'Created', true)",
        "INSERT INTO public.jobhistory (empno, jobcode, effdate, salary, deptcode) "
        "VALUES ('RX116', 'RJ01', '2026-12-16', 1600, 'RD2')",
        create_lock,
        "SELECT (SELECT is_deleted FROM public.employee WHERE empno = 'RX116') "
        "AND NOT EXISTS (SELECT 1 FROM public.jobhistory "
        "WHERE empno = 'RX116' AND NOT is_deleted)",
    )
    rekey_lock = (73194, 4)
    exercise_parent_fk_path(
        "rekey-deleted-parent->employee",
        "UPDATE public.employee SET empno = 'RX120', is_deleted = true "
        "WHERE empno = 'RX119'",
        "UPDATE public.jobhistory SET empno = 'RX120' "
        "WHERE empno = 'RX118' AND jobcode = 'RJ01' AND effdate = '2026-12-15'",
        rekey_lock,
        "SELECT (SELECT is_deleted FROM public.employee WHERE empno = 'RX120') "
        "AND EXISTS (SELECT 1 FROM public.jobhistory "
        "WHERE empno = 'RX118' AND jobcode = 'RJ01' "
        "AND effdate = '2026-12-15' AND NOT is_deleted) "
        "AND NOT EXISTS (SELECT 1 FROM public.jobhistory "
        "WHERE empno = 'RX120' AND jobcode = 'RJ01' AND effdate = '2026-12-15')",
    )

    exercise_child_first()
    exercise_repeatable_read_stale_snapshot()
    exercise_mixed_child_writes()
    check_reparenting()
    check_pricehist_authorization_order()


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"FAIL: {error}", file=sys.stderr)
        sys.exit(1)
