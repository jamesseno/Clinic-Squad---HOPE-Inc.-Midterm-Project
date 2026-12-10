import { collectPages } from "@/lib/collect-pages";
import { jobCodePattern, loadJobOptions } from "@/lib/job-filters";
import { NextResponse } from "next/server";
import { hasAnyBusinessRight } from "@/lib/business-access";
import { getSprint2ApiContext, hasRight, isManager, mapBusinessDatabaseError } from "@/lib/sprint2-api";
import { employeeListRights } from "@/lib/workspace-navigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

type EmployeeRow = {
  empno: string;
  firstname: string | null;
  lastname: string | null;
  is_deleted?: boolean;
  stamp?: string | null;
};

type PositionRow = {
  empno: string;
  jobcode: string | null;
  jobdesc: string | null;
  deptname: string | null;
  deptcode: string | null;
};

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

function databaseFailure(error: { code?: string; message?: string }, operation: string) {
  if (error.code === "42501") {
    console.error(`Employee database access denied during ${operation}:`, error.message);
    return fail("Employees could not load because the database is missing read permissions.", 503);
  }
  const mapped = mapBusinessDatabaseError(error, operation);
  return fail(mapped.error, mapped.status);
}

export async function GET(request: Request) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasAnyBusinessRight(context.access, employeeListRights)) return fail("You do not have Employee access.", 403);

  const params = new URL(request.url).searchParams;
  if ([...params.keys()].some((key) => !["q", "gender", "status", "department", "job"].includes(key) || params.getAll(key).length !== 1)) {
    return fail("Invalid Employee filters.", 400);
  }

  const department = params.get("department") ?? "";
  if (department && !/^[\w-]{1,3}$/.test(department)) return fail("Choose a valid department.", 400);
  const job = params.get("job") ?? "";
  if (job && !jobCodePattern.test(job)) return fail("Choose a valid job.", 400);
  const search = (params.get("q") ?? "").trim();
  if (search.length > 100) return fail("Employee search must be 100 characters or fewer.", 400);
  const gender = params.get("gender") ?? "";
  if (gender !== "" && gender !== "F" && gender !== "M") return fail("Choose a valid gender filter.", 400);

  const status = params.get("status") ?? "active";
  if (!["active", "inactive", "all"].includes(status)) return fail("Choose Active, Inactive, or All.", 400);

  const canViewMetadata = isManager(context.access) && hasRight(context, "delete_employee");
  const canViewDeleted = canViewMetadata;
  if (status !== "active" && !canViewDeleted) return fail("You cannot view inactive employees.", 403);

  let employeeData: EmployeeRow[] | null;
  if (canViewMetadata) {
    let query = context.admin.from("employee").select("empno, firstname, lastname, is_deleted, stamp").order("empno", { ascending: true });
    if (status !== "all") query = query.eq("is_deleted", status === "inactive");
    if (gender) query = query.eq("gender", gender);
    const { data, error } = await collectPages((start,end) => query.range(start,end));
    if (error) return databaseFailure(error, "employee list");
    employeeData = (data ?? []) as unknown as EmployeeRow[];
  } else {
    let query = context.admin.from("employee").select("empno, firstname, lastname").order("empno", { ascending: true }).eq("is_deleted", false);
    if (gender) query = query.eq("gender", gender);
    const { data, error } = await collectPages((start,end) => query.range(start,end));
    if (error) return databaseFailure(error, "employee list");
    employeeData = (data ?? []) as unknown as EmployeeRow[];
  }

  const filteredEmployees = employeeData.filter((employee) => {
    if (!search) return true;
    const needle = search.toLocaleLowerCase();
    return `${employee.empno} ${employee.firstname ?? ""} ${employee.lastname ?? ""}`.toLocaleLowerCase().includes(needle);
  });

  const employeeNumbers = filteredEmployees.map((employee) => employee.empno);
  const positionData: PositionRow[] = [];
  for (let start = 0; start < employeeNumbers.length; start += 100) {
    const { data, error } = await context.admin
      .from("employee_current_position").select("empno, jobcode, jobdesc, deptname, deptcode")
      .in("empno", employeeNumbers.slice(start,start+100));
    if (error) return databaseFailure(error, "employee current-position list");
    positionData.push(...((data ?? []) as PositionRow[]));
  }
  const [departments, jobOptions] = await Promise.all([
    context.admin.from("department").select("deptcode,deptname").eq("is_deleted",false).order("deptname"),
    loadJobOptions(context.admin),
  ]);
  if (departments.error) return databaseFailure(departments.error, "department filters");
  if (jobOptions.error) return databaseFailure(jobOptions.error, "job filters");

  const positions = new Map(positionData.map((position) => [position.empno, position]));
  const employees = filteredEmployees.filter(employee => {
    const position = positions.get(employee.empno);
    return (!department || position?.deptcode === department) && (!job || position?.jobcode === job);
  }).map((employee) => {
    const currentPosition = positions.get(employee.empno);
    return {
      empno: employee.empno,
      firstname: employee.firstname,
      lastname: employee.lastname,
      currentJob: currentPosition?.jobdesc ?? currentPosition?.jobcode ?? null,
      department: currentPosition?.deptname ?? null,
      ...(canViewMetadata ? { is_deleted: employee.is_deleted, stamp: employee.stamp } : {}),
    };
  });

  return NextResponse.json({
    employees,
    departments:departments.data.map(row => ({code:row.deptcode,name:row.deptname})),
    jobs: jobOptions.jobs,
    permissions: {
      canViewMetadata,
      canViewDeleted,
      add: hasRight(context, "add_employee"),
      edit: hasRight(context, "edit_employee"),
      archive: hasRight(context, "delete_employee"),
      history: hasRight(context, "view_job_history"),
    },
  }, { headers: noStore });
}

export async function POST(request: Request) {
  let payload: unknown;
  try { payload = await request.json(); } catch { return fail("Request body must be valid JSON.", 400); }

  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "add_employee")) return fail("You cannot add employees.", 403);

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return fail("Request body must be an object.", 400);
  const body = payload as Record<string, unknown>;
  const empno = typeof body.empno === "string" ? body.empno.trim().toUpperCase() : "";
  const lastname = typeof body.lastname === "string" ? body.lastname.trim() : "";
  const firstname = typeof body.firstname === "string" ? body.firstname.trim() : "";
  const gender = typeof body.gender === "string" ? body.gender.trim().toUpperCase() : "";
  const birthdate = typeof body.birthdate === "string" ? body.birthdate.trim() : null;
  const hiredate = typeof body.hiredate === "string" ? body.hiredate.trim() || null : null;

  if (!empno || empno.length > 5) return fail("Employee number must be 1-5 characters.", 400);
  if (!lastname || lastname.length > 15) return fail("Last name must be 1-15 characters.", 400);
  if (!firstname || firstname.length > 15) return fail("First name must be 1-15 characters.", 400);
  if (!["M", "F"].includes(gender)) return fail("Gender must be M or F.", 400);

  const { data, error } = await context.session
    .from("employee")
    .insert({ empno, lastname, firstname, gender, birthdate, hiredate })
    .select("empno, lastname, firstname, gender, hiredate, sepdate")
    .single();

  if (error) { const m = mapBusinessDatabaseError(error, "employee creation"); return fail(m.error, m.status); }
  return NextResponse.json({ employee: data }, { status: 201, headers: noStore });
}
