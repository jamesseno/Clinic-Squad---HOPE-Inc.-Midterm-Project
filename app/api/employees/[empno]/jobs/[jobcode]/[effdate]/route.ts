import { NextResponse } from "next/server";
import { isAssignmentDate, isAssignmentSalary, mapJobHistoryError } from "@/lib/job-history-api";
import { getSprint2ApiContext, hasRight } from "@/lib/sprint2-api";

const headers = { "Cache-Control": "no-store" };
type RouteContext = { params: Promise<{ empno: string; jobcode: string; effdate: string }> };

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers });
}

async function entryKey(route: RouteContext) {
  const { empno, jobcode, effdate } = await route.params;
  return empno.length <= 5 && jobcode.length <= 4 && isAssignmentDate(effdate)
    ? { p_empno: empno, p_jobcode: jobcode, p_effdate: effdate }
    : null;
}

export async function PATCH(request: Request, route: RouteContext) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "edit_job_history")) return fail("You cannot edit job history.", 403);

  const key = await entryKey(route);
  if (!key) return fail("Invalid assignment key.", 400);

  let payload: unknown;
  try { payload = await request.json(); } catch { return fail("Request body must be valid JSON.", 400); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return fail("Enter assignment changes.", 400);

  const { jobcode, deptcode, effdate, salary } = payload as Record<string, unknown>;
  const changes: Record<string, string | null> = {};
  if (jobcode !== undefined) {
    if (typeof jobcode !== "string" || !jobcode.trim() || jobcode.trim().length > 4) return fail("Choose a valid job.", 400);
    changes.jobcode = jobcode.trim();
  }
  if (deptcode !== undefined) {
    if (deptcode !== null && (typeof deptcode !== "string" || deptcode.trim().length > 3)) return fail("Choose a valid department.", 400);
    changes.deptcode = deptcode?.trim() || null;
  }
  if (effdate !== undefined) {
    if (typeof effdate !== "string" || !isAssignmentDate(effdate)) return fail("Enter a valid effective date.", 400);
    changes.effdate = effdate;
  }
  if (salary !== undefined) {
    if ((typeof salary !== "string" && typeof salary !== "number") || !isAssignmentSalary(String(salary))) {
      return fail("Enter a salary from 0 to 99,999,999.99 with up to two decimal places.", 400);
    }
    changes.salary = String(salary);
  }

  if (Object.keys(changes).length === 0) return fail("No fields to update.", 400);
  const { data, error } = await context.session.rpc("edit_employee_job_history", { ...key, p_changes: changes });
  if (error) {
    const mapped = mapJobHistoryError(error, "job history update");
    return fail(mapped.error, mapped.status);
  }
  if (!data) return fail("Active assignment not found. Refresh Job History.", 404);
  return NextResponse.json({ updated: true }, { headers });
}

async function setArchived(route: RouteContext, archived: boolean) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "delete_job_history")) return fail("You cannot change job history archive status.", 403);

  const key = await entryKey(route);
  if (!key) return fail("Invalid assignment key.", 400);
  const { data, error } = await context.session.rpc("set_employee_job_history_archived", { ...key, p_archived: archived });
  if (error) {
    const mapped = mapJobHistoryError(error, "job history archive status");
    return fail(mapped.error, mapped.status);
  }
  if (!data) return fail("Assignment not found or already updated. Refresh Job History.", 404);
  return NextResponse.json({ updated: true }, { headers });
}

export async function DELETE(_request: Request, route: RouteContext) { return setArchived(route, true); }
export async function POST(_request: Request, route: RouteContext) { return setArchived(route, false); }
