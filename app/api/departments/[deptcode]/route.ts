import { departmentColumns, departmentSaved } from "@/lib/department-api";
import { getSprint2ApiContext, hasRight, isManager, mapBusinessDatabaseError } from "@/lib/sprint2-api";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext { params: Promise<{ deptcode: string }>; }

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

async function updateDepartment(request: Request, route: RouteContext, action: "edit" | "delete" | "restore") {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  const manager = isManager(context.access);
  if (!hasRight(context, action === "edit" ? "edit_department" : "delete_department")
    || (action === "restore" && !manager)) return fail(`You cannot ${action} departments.`, 403);

  const { deptcode } = await route.params;
  const code = deptcode.toUpperCase();
  if (!code || code.length > 3) return fail("Department code must be 1-3 characters.", 400);

  let values: { deptname: string } | { is_deleted: boolean };
  if (action === "edit") {
    let payload: unknown;
    try { payload = await request.json(); } catch { return fail("Request body must be valid JSON.", 400); }
    if (!payload || typeof payload !== "object") return fail("Enter a department name.", 400);
    const { deptname } = payload as Record<string, unknown>;
    const name = typeof deptname === "string" ? deptname.trim() : "";
    if (!name || name.length > 20) return fail("Department name must be 1-20 characters.", 400);
    values = { deptname: name };
  } else {
    values = { is_deleted: action === "delete" };
  }

  const { data: current, error: lookupError } = await context.admin
    .from("department").select("is_deleted").eq("deptcode", code).maybeSingle();
  if (lookupError) {
    const mapped = mapBusinessDatabaseError(lookupError, "department lookup");
    return fail(mapped.error, mapped.status);
  }
  if (!current || (current.is_deleted && (action === "edit" || !manager))) {
    return fail("Department not found.", 404);
  }
  if (action !== "edit" && current.is_deleted === (action === "delete")) {
    return fail(action === "delete" ? "Department is already inactive." : "Department is already active.", 409);
  }

  const { data, error } = await context.session.from("department")
    .update(values).eq("deptcode", code).select(departmentColumns).maybeSingle();
  if (error) {
    const mapped = mapBusinessDatabaseError(error, `department ${action}`);
    return fail(mapped.error, mapped.status);
  }
  if (!data) return fail("Department not found.", 404);
  return departmentSaved(context, data);
}

export async function PATCH(request: Request, route: RouteContext) { return updateDepartment(request, route, "edit"); }
export async function DELETE(request: Request, route: RouteContext) { return updateDepartment(request, route, "delete"); }
export async function POST(request: Request, route: RouteContext) { return updateDepartment(request, route, "restore"); }
