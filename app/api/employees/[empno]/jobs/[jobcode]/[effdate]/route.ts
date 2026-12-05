import { NextResponse } from "next/server";
import { getSprint2ApiContext, hasRight, isManager, type Sprint2ApiContext } from "@/lib/sprint2-api";
import { mapJobHistoryDatabaseError } from "@/lib/job-history-api";
import {
  isSalaryOnlyPayload,
  isValidEffectiveDate,
  normalizeEmployeeCode,
  normalizeJobCode,
  parseJobHistoryDraft,
  parseSalary,
} from "@/lib/job-history-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

interface RouteContext { params: Promise<{ empno: string; jobcode: string; effdate: string }>; }

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

function databaseFailure(error: { code?: string; message?: string }, operation: string) {
  const mapped = mapJobHistoryDatabaseError(error, operation);
  return fail(mapped.error, mapped.status);
}

async function entryKey(route: RouteContext) {
  const params = await route.params;
  const empno = normalizeEmployeeCode(params.empno);
  const jobcode = normalizeJobCode(params.jobcode);
  return empno && jobcode && isValidEffectiveDate(params.effdate)
    ? { empno, jobcode, effdate: params.effdate }
    : null;
}

async function readEntry(context: Sprint2ApiContext, key: { empno: string; jobcode: string; effdate: string }) {
  return context.admin
    .from("jobhistory")
    .select(isManager(context.access)
      ? "empno, jobcode, effdate, salary, deptcode, is_deleted, stamp"
      : "empno, jobcode, effdate, salary, deptcode")
    .eq("empno", key.empno)
    .eq("jobcode", key.jobcode)
    .eq("effdate", key.effdate)
    .eq("is_deleted", false)
    .maybeSingle();
}

async function successWithReadback(context: Sprint2ApiContext, key: { empno: string; jobcode: string; effdate: string }) {
  const { data, error } = await readEntry(context, key);
  if (error) {
    console.error("Job History mutation readback failed:", error.code ?? "unknown");
    return NextResponse.json({ success: true }, { headers: noStore });
  }
  if (!data) return fail("Job History entry not found.", 404);
  return NextResponse.json({ jobHistory: data }, { headers: noStore });
}

async function employeeHistoryVisibility(context: Sprint2ApiContext, empno: string) {
  const { data: employee, error } = await context.admin
    .from("employee")
    .select("empno, is_deleted, sepdate")
    .eq("empno", empno)
    .maybeSingle();
  if (error) return { visible: false as const, error: databaseFailure(error, "Job History Employee lookup") };
  const canViewEmployeeMetadata = isManager(context.access) && hasRight(context, "delete_employee");
  if (!employee) return { visible: false as const, error: fail("Employee not found.", 404) };
  return {
    visible: true as const,
    canRead: canViewEmployeeMetadata || (!employee.is_deleted && !employee.sepdate),
  };
}

export async function PATCH(request: Request, route: RouteContext) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "edit_job_history")) return fail("You cannot edit Job History.", 403);

  const key = await entryKey(route);
  if (!key) return fail("Job History entry key is invalid.", 400);
  let body: unknown;
  try { body = await request.json(); } catch { return fail("Request body must be valid JSON.", 400); }

  const salaryPayload = isSalaryOnlyPayload(body) ? body : null;
  const canViewHistory = hasRight(context, "view_job_history");
  if (!salaryPayload && !canViewHistory) {
    return fail("Viewing Job History is required to edit job, department or effective date.", 403);
  }

  const employeeVisibility = canViewHistory
    ? await employeeHistoryVisibility(context, key.empno)
    : { visible: true as const, canRead: false };
  if (!employeeVisibility.visible) return employeeVisibility.error;

  if (salaryPayload) {
    const salary = parseSalary(salaryPayload.salary);
    if (salary === null) return fail("Salary must be between 0 and 99,999,999.99 with at most two decimals.", 400);
    const { error } = await context.session.rpc("update_job_history_salary", {
      p_empno: key.empno,
      p_jobcode: key.jobcode,
      p_effdate: key.effdate,
      p_salary: salary,
    });
    if (error) return databaseFailure(error, "Job History salary update");
    if (!canViewHistory || !employeeVisibility.canRead) {
      return NextResponse.json({ success: true }, { headers: noStore });
    }
    return successWithReadback(context, key);
  }

  const draft = parseJobHistoryDraft(body);
  if (!draft) return fail("Submit a valid job, effective date, salary and department.", 400);

  const { error } = await context.session.rpc("update_job_history", {
    p_empno: key.empno,
    p_old_jobcode: key.jobcode,
    p_old_effdate: key.effdate,
    p_jobcode: draft.jobcode,
    p_effdate: draft.effdate,
    p_salary: draft.salary,
    p_deptcode: draft.deptcode,
  });
  if (error) return databaseFailure(error, "Job History update");
  if (!employeeVisibility.canRead) return NextResponse.json({ success: true }, { headers: noStore });
  return successWithReadback(context, { empno: key.empno, jobcode: draft.jobcode, effdate: draft.effdate });
}

async function setDeleted(route: RouteContext, isDeleted: boolean) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "delete_job_history")) {
    return fail(isDeleted ? "You cannot delete Job History." : "You cannot restore Job History.", 403);
  }
  if (!isDeleted && !isManager(context.access)) return fail("You cannot restore Job History.", 403);
  const key = await entryKey(route);
  if (!key) return fail("Job History entry key is invalid.", 400);

  const { error } = await context.session.rpc("set_job_history_deleted", {
    p_empno: key.empno,
    p_jobcode: key.jobcode,
    p_effdate: key.effdate,
    p_is_deleted: isDeleted,
  });
  if (error) return databaseFailure(error, isDeleted ? "Job History delete" : "Job History restore");
  return NextResponse.json({ success: true }, { headers: noStore });
}

export async function DELETE(_request: Request, route: RouteContext) {
  return setDeleted(route, true);
}

export async function POST(_request: Request, route: RouteContext) {
  return setDeleted(route, false);
}
