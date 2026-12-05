import { NextResponse } from "next/server";
import { hasAnyBusinessRight } from "@/lib/business-access";
import { getSprint2ApiContext, hasRight, isManager, mapBusinessDatabaseError } from "@/lib/sprint2-api";
import { validateEmployeeInput } from "@/lib/employee-validation";
import { employeeListRights } from "@/lib/workspace-navigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

type EmployeeRow = {
  empno: string;
  firstname: string | null;
  lastname: string | null;
  sepdate?: string | null;
  is_deleted?: boolean;
  stamp?: string | null;
};

type PositionRow = {
  empno: string;
  jobcode: string | null;
  jobdesc: string | null;
  deptname: string | null;
};

function fail(error: string, status: number, fieldErrors?: Record<string, string>) {
  return NextResponse.json(fieldErrors ? { error, fieldErrors } : { error }, { status, headers: noStore });
}

function databaseFailure(error: { code?: string; message?: string }, operation: string) {
  const mapped = mapBusinessDatabaseError(error, operation);
  return fail(mapped.error, mapped.status);
}

export async function GET(request: Request) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasAnyBusinessRight(context.access, employeeListRights)) return fail("You do not have Employee access.", 403);

  const params = new URL(request.url).searchParams;
  if ([...params.keys()].some((key) => !["q", "gender", "status"].includes(key) || params.getAll(key).length !== 1)) {
    return fail("Invalid Employee filters.", 400);
  }

  const search = (params.get("q") ?? "").trim();
  if (search.length > 100) return fail("Employee search must be 100 characters or fewer.", 400);
  const gender = params.get("gender") ?? "";
  if (gender !== "" && gender !== "F" && gender !== "M") return fail("Choose a valid gender filter.", 400);

  const status = params.get("status") ?? "active";
  if (!["active", "inactive", "all"].includes(status)) return fail("Choose Active, Inactive, or All.", 400);

  const canDelete = hasRight(context, "delete_employee");
  const canViewMetadata = isManager(context.access) && canDelete;
  const canViewDeleted = canViewMetadata;
  const canAccessJobHistory = hasAnyBusinessRight(context.access, [
    "view_job_history",
    "add_job_history",
    "edit_job_history",
    "delete_job_history",
  ]);
  if (status !== "active" && !canViewDeleted) return fail("You cannot view inactive employees.", 403);

  let employeeData: EmployeeRow[] | null;
  if (canViewMetadata) {
    let query = context.admin.from("employee").select("empno, firstname, lastname, sepdate, is_deleted, stamp").order("empno", { ascending: true });
    if (status === "active") query = query.eq("is_deleted", false).is("sepdate", null);
    if (status === "inactive") query = query.eq("is_deleted", true);
    if (gender) query = query.eq("gender", gender);
    const { data, error } = await query;
    if (error) return databaseFailure(error, "employee list");
    employeeData = (data ?? []) as unknown as EmployeeRow[];
  } else {
    let query = context.admin.from("employee").select("empno, firstname, lastname").order("empno", { ascending: true }).eq("is_deleted", false).is("sepdate", null);
    if (gender) query = query.eq("gender", gender);
    const { data, error } = await query;
    if (error) return databaseFailure(error, "employee list");
    employeeData = (data ?? []) as unknown as EmployeeRow[];
  }

  const filteredEmployees = employeeData.filter((employee) => {
    if (!search) return true;
    const needle = search.toLocaleLowerCase();
    return `${employee.empno} ${employee.firstname ?? ""} ${employee.lastname ?? ""}`.toLocaleLowerCase().includes(needle);
  });

  const employeeNumbers = filteredEmployees.map((employee) => employee.empno);
  let positionData: PositionRow[] = [];
  if (employeeNumbers.length > 0) {
    const { data, error } = await context.admin
      .from("employee_current_position")
      .select("empno, jobcode, jobdesc, deptname")
      .in("empno", employeeNumbers);
    if (error) return databaseFailure(error, "employee current-position list");
    positionData = (data ?? []) as PositionRow[];
  }

  const positions = new Map(positionData.map((position) => [position.empno, position]));
  const employees = filteredEmployees.map((employee) => {
    const currentPosition = positions.get(employee.empno);
    return {
      empno: employee.empno,
      firstname: employee.firstname,
      lastname: employee.lastname,
      currentJob: currentPosition?.jobdesc ?? currentPosition?.jobcode ?? null,
      department: currentPosition?.deptname ?? null,
      ...(canViewMetadata ? { sepdate: employee.sepdate, is_deleted: employee.is_deleted, stamp: employee.stamp } : {}),
    };
  });

  return NextResponse.json({
    employees,
    permissions: {
      add: hasRight(context, "add_employee"),
      edit: hasRight(context, "edit_employee"),
      delete: canDelete,
      canRestore: canViewMetadata,
      canViewMetadata,
      canViewDeleted,
      canAccessJobHistory,
    },
  }, { headers: noStore });
}

export async function POST(request: Request) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "add_employee")) return fail("You cannot add Employees.", 403);

  let payload: unknown;
  try { payload = await request.json(); } catch { return fail("Request body must be valid JSON.", 400); }
  const validation = validateEmployeeInput(payload);
  if (!validation.ok) return fail(validation.error, 400, validation.fieldErrors);

  const { data, error } = await context.session
    .from("employee")
    .insert(validation.value)
    .select("empno, firstname, lastname")
    .single();
  if (error) return databaseFailure(error, "employee creation");
  return NextResponse.json({ employee: data }, { status: 201, headers: noStore });
}
