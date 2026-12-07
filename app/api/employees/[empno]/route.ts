import { NextResponse } from "next/server";
import { getSprint2ApiContext, hasRight, isManager, mapBusinessDatabaseError } from "@/lib/sprint2-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const editColumns = "empno, lastname, firstname, gender, hiredate, sepdate";
const noStore = { "Cache-Control": "no-store" } as const;

interface RouteContext { params: Promise<{ empno: string }>; }

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

export async function GET(_request: Request, route: RouteContext) {
  const { empno } = await route.params;
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "edit_employee")) return fail("You cannot edit employees.", 403);

  const { data, error } = await context.admin.from("employee")
    .select(editColumns).eq("empno", empno.toUpperCase()).eq("is_deleted", false).maybeSingle();
  if (error) {
    const mapped = mapBusinessDatabaseError(error, "employee edit lookup");
    return fail(mapped.error, mapped.status);
  }
  if (!data) return fail("Employee not found.", 404);
  return NextResponse.json({ employee: data }, { headers: noStore });
}

export async function PATCH(request: Request, route: RouteContext) {
  const { empno } = await route.params;
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "edit_employee")) return fail("You cannot edit employees.", 403);

  let payload: unknown;
  try { payload = await request.json(); } catch { return fail("Request body must be valid JSON.", 400); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return fail("Request body must be an object.", 400);
  const body = payload as Record<string, unknown>;
  const updates: Record<string, unknown> = {};
  if (typeof body.lastname === "string") updates.lastname = body.lastname.trim();
  if (typeof body.firstname === "string") updates.firstname = body.firstname.trim();
  if (typeof body.gender === "string") updates.gender = body.gender.trim().toUpperCase();
  if (typeof body.birthdate === "string") updates.birthdate = body.birthdate.trim() || null;
  if (typeof body.hiredate === "string") updates.hiredate = body.hiredate.trim() || null;
  if (typeof body.sepdate === "string") updates.sepdate = body.sepdate.trim() || null;

  for (const field of ["firstname", "lastname"] as const) {
    const value = updates[field];
    if (typeof value === "string" && (!value || value.length > 15)) {
      return fail(`${field === "firstname" ? "First" : "Last"} name must be 1-15 characters.`, 400);
    }
  }
  if (updates.gender !== undefined && !["F", "M"].includes(String(updates.gender))) {
    return fail("Choose Female or Male.", 400);
  }

  if (Object.keys(updates).length === 0) return fail("No fields to update.", 400);

  const { data, error } = await context.session
    .from("employee")
    .update(updates)
    .eq("empno", empno.toUpperCase())
    .select(editColumns)
    .maybeSingle();

  if (error?.code === "23514" && error.message === "Separation date cannot be before the hire date.") {
    return fail(error.message, 400);
  }
  if (error?.code === "55000") return fail("Restore this employee before editing.", 409);
  if (error) { const m = mapBusinessDatabaseError(error, "employee update"); return fail(m.error, m.status); }
  if (!data) return fail("Employee not found.", 404);
  return NextResponse.json({ employee: data }, { headers: noStore });
}

export async function DELETE(_request: Request, route: RouteContext) {
  const { empno } = await route.params;
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "delete_employee")) return fail("You cannot delete employees.", 403);

  const code = empno.toUpperCase();
  const { data: current, error: lookupError } = await context.admin.from("employee").select("empno, is_deleted").eq("empno", code).maybeSingle();
  if (lookupError) {
    const mapped = mapBusinessDatabaseError(lookupError, "employee status lookup");
    return fail(mapped.error, mapped.status);
  }
  if (!current || (current.is_deleted && !isManager(context.access))) return fail("Employee not found.", 404);
  if (current.is_deleted) return fail("Employee is already deleted.", 409);

  const { error } = await context.session.from("employee").update({ is_deleted: true }).eq("empno", code);
  if (error) { const m = mapBusinessDatabaseError(error, "employee delete"); return fail(m.error, m.status); }

  const { data: updated } = await context.admin.from("employee").select("empno, is_deleted, stamp").eq("empno", code).maybeSingle();
  if (!updated || !updated.is_deleted) return fail("Delete could not be verified.", 500);
  return NextResponse.json({ employee: isManager(context.access) ? updated : { empno: code } }, { headers: noStore });
}

export async function POST(_request: Request, route: RouteContext) {
  const { empno } = await route.params;
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!isManager(context.access) || !hasRight(context, "delete_employee")) return fail("You cannot restore employees.", 403);

  const code = empno.toUpperCase();
  const { data: current, error: lookupError } = await context.admin.from("employee").select("empno, is_deleted").eq("empno", code).maybeSingle();
  if (lookupError) {
    const mapped = mapBusinessDatabaseError(lookupError, "employee status lookup");
    return fail(mapped.error, mapped.status);
  }
  if (!current) return fail("Employee not found.", 404);
  if (!current.is_deleted) return fail("Employee is already active.", 409);

  const { error } = await context.session.from("employee").update({ is_deleted: false }).eq("empno", code);
  if (error) { const m = mapBusinessDatabaseError(error, "employee restore"); return fail(m.error, m.status); }

  const { data: updated } = await context.admin.from("employee").select("empno, is_deleted, stamp").eq("empno", code).maybeSingle();
  if (!updated || updated.is_deleted) return fail("Restore could not be verified.", 500);
  return NextResponse.json({ employee: updated }, { headers: noStore });
}
