import { NextResponse } from "next/server";
import type { BusinessRight } from "@/lib/business-access";
import { getSprint2ApiContext, hasRight, isManager, mapBusinessDatabaseError } from "@/lib/sprint2-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

interface RouteContext { params: Promise<{ empno: string }>; }

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

export async function GET(_request: Request, route: RouteContext) {
  const { empno } = await route.params;
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!context.access.rights.has("view_job_history" as BusinessRight)) return fail("You do not have Job History access.", 403);

  const { data: employee, error: employeeError } = await context.admin.from("employee")
    .select("is_deleted").eq("empno", empno.toUpperCase()).maybeSingle();
  if (employeeError) {
    const mapped = mapBusinessDatabaseError(employeeError, "job history employee lookup");
    return fail(mapped.error, mapped.status);
  }
  if (!employee || (employee.is_deleted && !(isManager(context.access) && hasRight(context, "delete_employee")))) {
    return fail("Employee not found.", 404);
  }

  const { data, error } = await context.admin
    .from("jobhistory")
    .select("empno, jobcode, effdate, salary, deptcode")
    .eq("empno", empno.toUpperCase())
    .eq("is_deleted", false)
    .order("effdate", { ascending: false })
    .order("jobcode", { ascending: true });

  if (error) { const m = mapBusinessDatabaseError(error, "job history list"); return fail(m.error, m.status); }

  return NextResponse.json({ jobs: data ?? [], permissions: { canViewSalary: true } }, { headers: noStore });
}

export async function POST(request: Request, route: RouteContext) {
  const { empno } = await route.params;
  let payload: unknown;
  try { payload = await request.json(); } catch { return fail("Request body must be valid JSON.", 400); }

  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!context.access.rights.has("add_job_history" as BusinessRight)) return fail("You cannot add job history.", 403);

  const body = payload as Record<string, unknown>;
  const jobcode = typeof body.jobcode === "string" ? body.jobcode.trim().toUpperCase() : "";
  const effdate = typeof body.effdate === "string" ? body.effdate.trim() : "";
  const salary = typeof body.salary === "number" ? body.salary : Number(body.salary);
  const deptcode = typeof body.deptcode === "string" ? body.deptcode.trim().toUpperCase() : null;

  if (!jobcode) return fail("Job code is required.", 400);
  if (!effdate) return fail("Effective date is required.", 400);
  if (!Number.isFinite(salary) || salary < 0) return fail("Salary must be 0 or greater.", 400);

  const { data, error } = await context.session
    .from("jobhistory")
    .insert({ empno: empno.toUpperCase(), jobcode, effdate, salary, deptcode })
    .select("empno, jobcode, effdate, salary, deptcode, is_deleted, stamp")
    .single();

  if (error) { const m = mapBusinessDatabaseError(error, "job history creation"); return fail(m.error, m.status); }
  return NextResponse.json({ jobHistory: data }, { status: 201, headers: noStore });
}
