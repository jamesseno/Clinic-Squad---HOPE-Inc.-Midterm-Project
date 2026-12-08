import { NextResponse } from "next/server";
import { getSprint2ApiContext, hasRight, isManager, mapBusinessDatabaseError } from "@/lib/sprint2-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

interface RouteContext { params: Promise<{ empno: string }>; }

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

export async function GET(request: Request, route: RouteContext) {
  const { empno } = await route.params;
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "view_job_history")) return fail("You do not have Job History access.", 403);

  const { data: employee, error: employeeError } = await context.admin.from("employee")
    .select("is_deleted").eq("empno", empno.toUpperCase()).maybeSingle();
  if (employeeError) {
    const mapped = mapBusinessDatabaseError(employeeError, "job history employee lookup");
    return fail(mapped.error, mapped.status);
  }
  if (!employee || (employee.is_deleted && !(isManager(context.access) && hasRight(context, "delete_employee")))) {
    return fail("Employee not found.", 404);
  }

  const canAdd = !employee.is_deleted && hasRight(context, "add_job_history");
  if (new URL(request.url).searchParams.get("mode") === "options") {
    if (!canAdd) return fail("You cannot add job history for this employee.", 403);
    const [jobs, departments] = await Promise.all([
      context.admin.from("job").select("jobcode, jobdesc").eq("is_deleted", false).order("jobcode"),
      context.admin.from("department").select("deptcode, deptname").eq("is_deleted", false).order("deptcode"),
    ]);
    const error = jobs.error ?? departments.error;
    if (error) {
      const mapped = mapBusinessDatabaseError(error, "job history options");
      return fail(mapped.error, mapped.status);
    }
    return NextResponse.json({ jobs: jobs.data ?? [], departments: departments.data ?? [] }, { headers: noStore });
  }

  const { data, error } = await context.admin
    .from("jobhistory")
    .select("empno, jobcode, effdate, salary, deptcode")
    .eq("empno", empno.toUpperCase())
    .eq("is_deleted", false)
    .order("effdate", { ascending: false })
    .order("jobcode", { ascending: true });

  if (error) { const m = mapBusinessDatabaseError(error, "job history list"); return fail(m.error, m.status); }

  return NextResponse.json({ jobs: data ?? [], permissions: { canViewSalary: true, canAdd } }, { headers: noStore });
}

export async function POST(request: Request, route: RouteContext) {
  const { empno } = await route.params;
  let payload: unknown;
  try { payload = await request.json(); } catch { return fail("Request body must be valid JSON.", 400); }

  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "add_job_history")) return fail("You cannot add job history.", 403);

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return fail("Enter a job history entry.", 400);
  const body = payload as Record<string, unknown>;
  const jobcode = typeof body.jobcode === "string" ? body.jobcode.trim().toUpperCase() : "";
  const effdate = typeof body.effdate === "string" ? body.effdate.trim() : "";
  const salary = typeof body.salary === "string" || typeof body.salary === "number" ? String(body.salary).trim() : "";
  const deptcode = typeof body.deptcode === "string" ? body.deptcode.trim().toUpperCase() : "";

  if (!jobcode || jobcode.length > 4) return fail("Choose a valid job.", 400);
  if (deptcode.length > 3) return fail("Choose a valid department.", 400);
  const date = new Date(effdate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effdate) || effdate.startsWith("0000")
    || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== effdate) {
    return fail("Enter a valid effective date.", 400);
  }
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(salary)) return fail("Enter a salary from 0 to 99,999,999.99 with up to two decimal places.", 400);

  const { error } = await context.session.rpc("add_employee_job_history", {
    p_empno: empno.toUpperCase(),
    p_jobcode: jobcode,
    p_effdate: effdate,
    p_salary: salary,
    p_deptcode: deptcode || null,
  });
  if (error?.code === "23505") return fail("An assignment already exists for this effective date.", 409);
  if (error?.code === "23503" || error?.code === "23514") {
    return fail("The employee, job, or department is missing or inactive. Refresh and try again.", 409);
  }
  if (error) {
    const mapped = mapBusinessDatabaseError(error, "job history creation");
    return fail(mapped.error, mapped.status);
  }
  return NextResponse.json({ jobHistory: {
    empno: empno.toUpperCase(), jobcode, effdate, deptcode: deptcode || null,
    ...(hasRight(context, "view_job_history") ? { salary: Number(salary) } : {}),
  } }, { status: 201, headers: noStore });
}
