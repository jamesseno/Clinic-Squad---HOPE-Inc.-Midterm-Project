import { NextResponse } from "next/server";
import { getSprint2ApiContext, hasRight, isManager, mapBusinessDatabaseError } from "@/lib/sprint2-api";
import { isEmployeeNo, validateEmployeeInput } from "@/lib/employee-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext { params: Promise<{ empno: string }> }
const noStore = { "Cache-Control": "no-store" };

function fail(error: string, status: number, fieldErrors?: Record<string, string>) {
  return NextResponse.json(fieldErrors ? { error, fieldErrors } : { error }, { status, headers: noStore });
}

function databaseFailure(error: { code?: string; message?: string }, operation: string) {
  if (error.code === "55000") return fail("Employee changed before it could be saved. Reload and try again.", 409);
  const mapped = mapBusinessDatabaseError(error, operation);
  return fail(mapped.error, mapped.status);
}

async function employeeNumber(route: RouteContext) {
  const { empno } = await route.params;
  return isEmployeeNo(empno) ? empno : null;
}

export async function GET(_request: Request, route: RouteContext) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "edit_employee")) return fail("You cannot edit Employees.", 403);
  const empno = await employeeNumber(route);
  if (!empno) return fail("Enter a valid Employee No. (up to 5 characters).", 400);

  const { data, error } = await context.admin
    .from("employee")
    .select("empno, firstname, lastname, gender, birthdate, hiredate, sepdate, is_deleted")
    .eq("empno", empno)
    .maybeSingle();
  if (error) return databaseFailure(error, "employee edit lookup");
  if (!data || data.is_deleted) return fail("Employee not found.", 404);

  return NextResponse.json({
    employee: {
      empno: data.empno,
      firstname: data.firstname,
      lastname: data.lastname,
      gender: data.gender,
      birthdate: data.birthdate,
      hiredate: data.hiredate,
      sepdate: data.sepdate,
    },
  }, { headers: noStore });
}

export async function PATCH(request: Request, route: RouteContext) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "edit_employee")) return fail("You cannot edit Employees.", 403);
  const empno = await employeeNumber(route);
  if (!empno) return fail("Enter a valid Employee No. (up to 5 characters).", 400);

  let payload: unknown;
  try { payload = await request.json(); } catch { return fail("Request body must be valid JSON.", 400); }
  const validation = validateEmployeeInput(payload, true);
  if (!validation.ok) return fail(validation.error, 400, validation.fieldErrors);

  const { data: current, error: lookupError } = await context.admin
    .from("employee")
    .select("empno, is_deleted")
    .eq("empno", empno)
    .maybeSingle();
  if (lookupError) return databaseFailure(lookupError, "employee edit lookup");
  if (!current || current.is_deleted) return fail("Employee not found.", 404);

  const { data, error } = await context.session
    .from("employee")
    .update(validation.value)
    .eq("empno", empno)
    .select("empno, firstname, lastname")
    .maybeSingle();
  if (error) return databaseFailure(error, "employee edit");
  if (!data) return fail("Employee not found.", 404);

  return NextResponse.json({ employee: data }, { headers: noStore });
}

export async function DELETE(_request: Request, route: RouteContext) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "delete_employee")) return fail("You cannot archive Employees.", 403);
  const empno = await employeeNumber(route);
  if (!empno) return fail("Enter a valid Employee No. (up to 5 characters).", 400);

  const { data: current, error: lookupError } = await context.admin
    .from("employee")
    .select("empno, is_deleted")
    .eq("empno", empno)
    .maybeSingle();
  if (lookupError) return databaseFailure(lookupError, "employee archive lookup");
  if (!current) return fail("Employee not found.", 404);
  if (current.is_deleted) return fail("Employee could not be archived. Reload the list and try again.", 409);

  const { data, error } = await context.session
    .from("employee")
    .update({ is_deleted: true })
    .eq("empno", empno)
    .select("empno")
    .maybeSingle();
  if (error) return databaseFailure(error, "employee archive");
  if (!data) return fail("Employee could not be archived. Reload the list and try again.", 409);

  return NextResponse.json({ employee: { empno: data.empno } }, { headers: noStore });
}

export async function POST(_request: Request, route: RouteContext) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!isManager(context.access) || !hasRight(context, "delete_employee")) {
    return fail("You cannot restore Employees.", 403);
  }
  const empno = await employeeNumber(route);
  if (!empno) return fail("Enter a valid Employee No. (up to 5 characters).", 400);

  const { data: current, error: lookupError } = await context.admin
    .from("employee")
    .select("empno, is_deleted")
    .eq("empno", empno)
    .maybeSingle();
  if (lookupError) return databaseFailure(lookupError, "employee restore lookup");
  if (!current) return fail("Employee not found.", 404);
  if (!current.is_deleted) return fail("Employee could not be restored. Reload the list and try again.", 409);

  const { data, error } = await context.session
    .from("employee")
    .update({ is_deleted: false })
    .eq("empno", empno)
    .select("empno")
    .maybeSingle();
  if (error) return databaseFailure(error, "employee restore");
  if (!data) return fail("Employee could not be restored. Reload the list and try again.", 409);

  return NextResponse.json({ employee: { empno: data.empno } }, { headers: noStore });
}
