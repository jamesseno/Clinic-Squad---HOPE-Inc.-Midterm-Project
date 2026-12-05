import { NextResponse } from "next/server";
import { hasAnyBusinessRight } from "@/lib/business-access";
import { getSprint2ApiContext, hasRight, isManager, mapBusinessDatabaseError } from "@/lib/sprint2-api";
import { normalizeEmployeeCode } from "@/lib/job-history-validation";
import { employeeListRights } from "@/lib/workspace-navigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

interface RouteContext { params: Promise<{ empno: string }> }

type EmployeeProfileRow = {
  empno: string;
  firstname: string | null;
  lastname: string | null;
  gender?: "F" | "M" | null;
  birthdate?: string | null;
  hiredate?: string | null;
  sepdate: string | null;
  is_deleted: boolean;
};

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

function databaseFailure(error: { code?: string; message?: string }, operation: string) {
  const mapped = mapBusinessDatabaseError(error, operation);
  return fail(mapped.error, mapped.status);
}

export async function GET(_request: Request, route: RouteContext) {
  const empno = normalizeEmployeeCode((await route.params).empno);
  if (!empno) return fail("Employee number is invalid.", 400);

  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasAnyBusinessRight(context.access, employeeListRights)) return fail("You do not have Employee access.", 403);

  const canViewMetadata = isManager(context.access) && hasRight(context, "delete_employee");
  const canEdit = hasRight(context, "edit_employee");
  const fields = ["empno", "firstname", "lastname", "sepdate", "is_deleted"];
  if (canEdit) fields.push("gender", "birthdate", "hiredate");

  const { data, error } = await context.admin
    .from("employee")
    .select(fields.join(", "))
    .eq("empno", empno)
    .maybeSingle();
  if (error) return databaseFailure(error, "employee profile lookup");

  const employee = data as unknown as EmployeeProfileRow | null;
  if (!employee || (!canViewMetadata && (employee.is_deleted || employee.sepdate))) {
    return fail("Employee profile not found.", 404);
  }

  const { data: currentPosition, error: positionError } = await context.admin
    .from("employee_current_position")
    .select("jobcode, jobdesc, effdate, deptcode, deptname")
    .eq("empno", empno)
    .maybeSingle();
  if (positionError) return databaseFailure(positionError, "employee profile current-position lookup");

  const historyPermissions = {
    view: hasRight(context, "view_job_history"),
    add: !employee.is_deleted && hasRight(context, "add_job_history"),
    edit: !employee.is_deleted && hasRight(context, "edit_job_history"),
    delete: hasRight(context, "delete_job_history"),
    canViewDeleted: isManager(context.access),
    canRestore: !employee.is_deleted && isManager(context.access) && hasRight(context, "delete_job_history"),
  };

  return NextResponse.json({
    profile: {
      empno: employee.empno,
      firstname: employee.firstname,
      lastname: employee.lastname,
      ...(canEdit ? {
        gender: employee.gender,
        birthdate: employee.birthdate,
        hiredate: employee.hiredate,
      } : {}),
      ...(canViewMetadata ? {
        sepdate: employee.sepdate,
        status: employee.is_deleted ? "Inactive" : employee.sepdate ? "Separated" : "Active",
      } : {}),
    },
    currentAssignment: currentPosition ?? null,
    permissions: { canViewMetadata, history: historyPermissions },
  }, { headers: noStore });
}
