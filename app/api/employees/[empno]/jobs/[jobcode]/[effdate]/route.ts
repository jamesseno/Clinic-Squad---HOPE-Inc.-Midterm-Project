import { NextResponse } from "next/server";
import type { BusinessRight } from "@/lib/business-access";
import { getSprint2ApiContext, mapBusinessDatabaseError } from "@/lib/sprint2-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

interface RouteContext { params: Promise<{ empno: string; jobcode: string; effdate: string }>; }

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

export async function PATCH(request: Request, route: RouteContext) {
  const { empno, jobcode, effdate } = await route.params;
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!context.access.rights.has("edit_job_history" as BusinessRight)) return fail("You cannot edit job history.", 403);

  let payload: unknown;
  try { payload = await request.json(); } catch { return fail("Request body must be valid JSON.", 400); }
  const body = payload as Record<string, unknown>;
  const updates: Record<string, unknown> = {};
  if (typeof body.salary === "number") updates.salary = body.salary;
  if (typeof body.deptcode === "string") updates.deptcode = body.deptcode.trim().toUpperCase() || null;
  else if (body.deptcode === null) updates.deptcode = null;
  if (typeof body.jobcode === "string") updates.jobcode = body.jobcode.trim().toUpperCase();

  if (Object.keys(updates).length === 0) return fail("No fields to update.", 400);

  if (typeof updates.salary === "number"
    && (!Number.isFinite(updates.salary) || updates.salary < 0 || updates.salary > 99999999.99)) {
    return fail("Salary must be between 0 and 99,999,999.99.", 400);
  }

  const canViewHistory = context.access.rights.has("view_job_history" as BusinessRight);
  const hasPositionChanges = Object.hasOwn(updates, "jobcode") || Object.hasOwn(updates, "deptcode");
  if (!canViewHistory && hasPositionChanges) {
    return fail("Viewing Job History is required to edit job or department details.", 403);
  }

  if (typeof updates.salary === "number" && !hasPositionChanges) {
    const { error } = await context.session.rpc("update_job_history_salary", {
      p_empno: empno.toUpperCase(),
      p_jobcode: jobcode.toUpperCase(),
      p_effdate: effdate,
      p_salary: updates.salary,
    });

    if (error) { const m = mapBusinessDatabaseError(error, "job history salary update"); return fail(m.error, m.status); }
    if (!canViewHistory) return NextResponse.json({ success: true }, { headers: noStore });

    const { data, error: readError } = await context.session
      .from("jobhistory")
      .select("empno, jobcode, effdate, salary, deptcode, is_deleted, stamp")
      .eq("empno", empno.toUpperCase())
      .eq("jobcode", jobcode.toUpperCase())
      .eq("effdate", effdate)
      .eq("is_deleted", false)
      .maybeSingle();

    if (readError) { const m = mapBusinessDatabaseError(readError, "job history salary readback"); return fail(m.error, m.status); }
    if (!data) return fail("Job history entry not found.", 404);
    return NextResponse.json({ jobHistory: data }, { headers: noStore });
  }

  if (!canViewHistory) return fail("Viewing Job History is required to edit position details.", 403);

  // Position changes stay in one RLS-checked update for users who may view the history.
  const { data, error } = await context.session
    .from("jobhistory")
    .update(updates)
    .eq("empno", empno.toUpperCase())
    .eq("jobcode", jobcode.toUpperCase())
    .eq("effdate", effdate)
    .eq("is_deleted", false)
    .select("empno, jobcode, effdate, salary, deptcode, is_deleted, stamp")
    .maybeSingle();

  if (error) { const m = mapBusinessDatabaseError(error, "job history update"); return fail(m.error, m.status); }
  if (!data) return fail("Job history entry not found.", 404);
  return NextResponse.json({ jobHistory: data }, { headers: noStore });
}

export async function DELETE(_request: Request, route: RouteContext) {
  const { empno, jobcode, effdate } = await route.params;
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!context.access.rights.has("delete_job_history" as BusinessRight)) return fail("You cannot delete job history.", 403);

  const { data: current } = await context.admin
    .from("jobhistory")
    .select("empno, jobcode, effdate, is_deleted")
    .eq("empno", empno.toUpperCase())
    .eq("jobcode", jobcode.toUpperCase())
    .eq("effdate", effdate)
    .maybeSingle();

  if (!current) return fail("Job history entry not found.", 404);
  if (current.is_deleted) return fail("Entry is already deleted.", 409);

  const { error } = await context.session.rpc("set_job_history_deleted", {
    p_empno: empno.toUpperCase(),
    p_jobcode: jobcode.toUpperCase(),
    p_effdate: effdate,
    p_is_deleted: true,
  });

  if (error) { const m = mapBusinessDatabaseError(error, "job history delete"); return fail(m.error, m.status); }

  const { data: updated, error: verificationError } = await context.admin
    .from("jobhistory")
    .select("is_deleted")
    .eq("empno", empno.toUpperCase())
    .eq("jobcode", jobcode.toUpperCase())
    .eq("effdate", effdate)
    .maybeSingle();

  if (verificationError) { const m = mapBusinessDatabaseError(verificationError, "job history delete verification"); return fail(m.error, m.status); }
  if (!updated || !updated.is_deleted) return fail("Delete could not be verified.", 500);
  return NextResponse.json({ success: true }, { headers: noStore });
}

export async function POST(_request: Request, route: RouteContext) {
  const { empno, jobcode, effdate } = await route.params;
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!context.access.rights.has("delete_job_history" as BusinessRight)) return fail("You cannot restore job history.", 403);

  const { data: current } = await context.admin
    .from("jobhistory")
    .select("empno, jobcode, effdate, is_deleted")
    .eq("empno", empno.toUpperCase())
    .eq("jobcode", jobcode.toUpperCase())
    .eq("effdate", effdate)
    .maybeSingle();

  if (!current) return fail("Job history entry not found.", 404);
  if (!current.is_deleted) return fail("Entry is already active.", 409);

  const { error } = await context.session.rpc("set_job_history_deleted", {
    p_empno: empno.toUpperCase(),
    p_jobcode: jobcode.toUpperCase(),
    p_effdate: effdate,
    p_is_deleted: false,
  });

  if (error) { const m = mapBusinessDatabaseError(error, "job history restore"); return fail(m.error, m.status); }

  const { data: updated, error: verificationError } = await context.admin
    .from("jobhistory")
    .select("is_deleted")
    .eq("empno", empno.toUpperCase())
    .eq("jobcode", jobcode.toUpperCase())
    .eq("effdate", effdate)
    .maybeSingle();

  if (verificationError) { const m = mapBusinessDatabaseError(verificationError, "job history restore verification"); return fail(m.error, m.status); }
  if (!updated || updated.is_deleted) return fail("Restore could not be verified.", 500);
  return NextResponse.json({ success: true }, { headers: noStore });
}
