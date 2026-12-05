import { NextResponse } from "next/server";
import { hasRight, isManager, getSprint2ApiContext, type Sprint2ApiContext } from "@/lib/sprint2-api";
import {
  normalizeEmployeeCode,
  parseJobHistoryDraft,
} from "@/lib/job-history-validation";
import { mapJobHistoryDatabaseError } from "@/lib/job-history-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

interface RouteContext { params: Promise<{ empno: string }>; }

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

function databaseFailure(error: { code?: string; message?: string }, operation: string) {
  const mapped = mapJobHistoryDatabaseError(error, operation);
  return fail(mapped.error, mapped.status);
}

async function loadEntry(context: Sprint2ApiContext, empno: string, jobcode: string, effdate: string) {
  return context.admin
    .from("jobhistory")
    .select(isManager(context.access)
      ? "empno, jobcode, effdate, salary, deptcode, is_deleted, stamp"
      : "empno, jobcode, effdate, salary, deptcode")
    .eq("empno", empno)
    .eq("jobcode", jobcode)
    .eq("effdate", effdate)
    .maybeSingle();
}

export async function GET(_request: Request, route: RouteContext) {
  const empno = normalizeEmployeeCode((await route.params).empno);
  if (!empno) return fail("Employee number is invalid.", 400);

  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "view_job_history")) return fail("You do not have Job History access.", 403);

  const manager = isManager(context.access);
  const canViewEmployeeMetadata = manager && hasRight(context, "delete_employee");
  const { data: employee, error: employeeError } = await context.admin
    .from("employee")
    .select("empno, is_deleted, sepdate")
    .eq("empno", empno)
    .maybeSingle();
  if (employeeError) return databaseFailure(employeeError, "Job History Employee lookup");
  if (!employee || (!canViewEmployeeMetadata && (employee.is_deleted || employee.sepdate))) {
    return fail("Employee not found.", 404);
  }

  let query = context.admin
    .from("jobhistory")
    .select(manager
      ? "empno, jobcode, effdate, salary, deptcode, is_deleted, stamp"
      : "empno, jobcode, effdate, salary, deptcode")
    .eq("empno", empno);
  if (!manager) query = query.eq("is_deleted", false);

  const { data, error } = await query.order("effdate", { ascending: false });
  if (error) return databaseFailure(error, "Job History list");

  const { data: current, error: currentError } = await context.admin
    .from("employee_current_job")
    .select("jobcode, effdate")
    .eq("empno", empno)
    .maybeSingle();
  if (currentError) return databaseFailure(currentError, "current Job History lookup");

  return NextResponse.json({
    jobs: data ?? [],
    current: current ? { jobcode: current.jobcode, effdate: current.effdate } : null,
    permissions: {
      add: !employee.is_deleted && hasRight(context, "add_job_history"),
      edit: !employee.is_deleted && hasRight(context, "edit_job_history"),
      delete: hasRight(context, "delete_job_history"),
      canRestore: manager && hasRight(context, "delete_job_history"),
      canViewDeleted: manager,
    },
  }, { headers: noStore });
}

export async function POST(request: Request, route: RouteContext) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "add_job_history")) return fail("You cannot add Job History.", 403);

  const empno = normalizeEmployeeCode((await route.params).empno);
  if (!empno) return fail("Employee number is invalid.", 400);
  let body: unknown;
  try { body = await request.json(); } catch { return fail("Request body must be valid JSON.", 400); }
  const draft = parseJobHistoryDraft(body);
  if (!draft) return fail("Enter a valid job, effective date, salary and department.", 400);

  const { data: employee, error: employeeError } = await context.admin
    .from("employee")
    .select("empno, is_deleted, sepdate")
    .eq("empno", empno)
    .maybeSingle();
  if (employeeError) return databaseFailure(employeeError, "Employee lookup for Job History");
  if (!employee || employee.is_deleted) return fail("Active Employee not found.", 404);
  const canReadEmployeeHistory = !employee.sepdate
    || (isManager(context.access) && hasRight(context, "delete_employee"));

  const { error } = await context.session.rpc("insert_job_history", {
    p_empno: empno,
    p_jobcode: draft.jobcode,
    p_effdate: draft.effdate,
    p_salary: draft.salary,
    p_deptcode: draft.deptcode,
  });
  if (error) return databaseFailure(error, "Job History creation");
  if (!hasRight(context, "view_job_history") || !canReadEmployeeHistory) {
    return NextResponse.json({ success: true }, { status: 201, headers: noStore });
  }

  const { data: jobHistory, error: readError } = await loadEntry(context, empno, draft.jobcode, draft.effdate);
  if (readError) {
    console.error("Job History creation readback failed:", readError.code ?? "unknown");
    return NextResponse.json({ success: true }, { status: 201, headers: noStore });
  }
  return NextResponse.json(jobHistory ? { jobHistory } : { success: true }, { status: 201, headers: noStore });
}
