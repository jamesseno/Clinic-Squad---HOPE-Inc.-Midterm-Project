import { NextResponse } from "next/server";
import {
  getSprint2ApiContext,
  hasRight,
  mapBusinessDatabaseError,
} from "@/lib/sprint2-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;
const reportRights = {
  product_master_list: "product_master_list",
  active_employees: "active_employees",
  all_employees: "all_employees",
  employee_job_history: "employee_job_history",
  top_customers: "top_customers",
  top_products: "top_products",
  top_sales: "top_sales",
} as const;

type ReportCode = keyof typeof reportRights;

interface ReportEmployee {
  empno: string;
  firstname: string | null;
  lastname: string | null;
}

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function filterBySearch<T extends object>(rows: T[], query: string, fields: readonly string[]) {
  const needle = query.toLowerCase();
  if (!needle) return rows;
  return rows.filter((row) =>
    fields.some((field) => {
      const value = (row as Record<string, unknown>)[field];
      return typeof value === "string" && value.toLowerCase().includes(needle);
    }),
  );
}

function employeeReportStatus(row: { is_deleted: boolean; sepdate: string | null }, asOf: string) {
  if (row.is_deleted) return "inactive";
  if (row.sepdate !== null && row.sepdate <= asOf) return "separated";
  return "active";
}

function mapError(error: { code?: string; message?: string }, operation: string) {
  if (error.code === "23514") {
    return { status: 409, error: "The report is unavailable because matching data is incomplete." };
  }
  return mapBusinessDatabaseError(error, operation);
}

export async function GET(request: Request) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);

  const params = new URL(request.url).searchParams;
  const reportValue = params.get("report");
  if (!reportValue || !Object.hasOwn(reportRights, reportValue)) return fail("Choose a supported report.", 400);
  const report = reportValue as ReportCode;
  if (!hasRight(context, reportRights[report])) {
    return fail("ACCESS DENIED: you do not have access to this report.", 403);
  }

  if (report === "employee_job_history" && !hasRight(context, "view_job_history")) {
    return fail("ACCESS DENIED: you do not have permission to view Job History.", 403);
  }

  const mode = params.get("mode");
  if (mode === "employees") {
    if (report !== "employee_job_history") return fail("Employee options are not available for this report.", 400);
    const query = (params.get("q") ?? "").trim();
    if (query.length > 100) return fail("Search text is too long.", 400);
    // shortcut: caps the selector at 1000 rows; add range pagination if the employee roster grows past that limit.
    const { data, error } = await context.admin
      .from("employee")
      .select("empno, firstname, lastname")
      .eq("is_deleted", false)
      .order("lastname", { ascending: true })
      .order("firstname", { ascending: true })
      .limit(1000);
    if (error) {
      const mapped = mapError(error, "Employee Job History options");
      return fail(mapped.error, mapped.status);
    }
    return NextResponse.json({
      employees: filterBySearch((data ?? []) as ReportEmployee[], query, ["empno", "firstname", "lastname"]),
    }, { headers: noStore });
  }
  if (mode !== null) return fail("Unsupported report query.", 400);

  if (report === "top_customers" || report === "top_products" || report === "top_sales") {
    const from = params.get("from") ?? "";
    const to = params.get("to") ?? "";
    const topN = Number(params.get("topN"));
    if (!isIsoDate(from) || !isIsoDate(to)) return fail("Enter valid start and end dates.", 400);
    if (from > to) return fail("The start date must be on or before the end date.", 400);
    if (!Number.isInteger(topN) || topN < 1 || topN > 100) return fail("Choose Top N from 1 to 100.", 400);

    const rpcName = report === "top_customers"
      ? "report_top_customers"
      : report === "top_products"
        ? "report_top_products"
        : "report_top_sales";
    const { data, error } = await context.session.rpc(rpcName, {
      p_from: from,
      p_to: to,
      p_top_n: topN,
      p_empno: null,
    });
    if (error) {
      const mapped = mapError(error, `${report.replaceAll("_", " ")} report`);
      return fail(mapped.error, mapped.status);
    }

    let rows = (data ?? []) as Array<Record<string, unknown> & {
      custno: string | null;
      empno: string | null;
    }>;
    if (report === "top_sales" && rows.length) {
      const customerNos = [...new Set(rows.flatMap((row) => row.custno ? [row.custno] : []))];
      const employeeNos = [...new Set(rows.flatMap((row) => row.empno ? [row.empno] : []))];
      const customerNames = new Map<string, string>();
      const employeeNames = new Map<string, string>();

      if (customerNos.length) {
        const { data: customers, error: customerError } = await context.admin
          .from("customer")
          .select("custno, custname")
          .eq("is_deleted", false)
          .in("custno", customerNos);
        if (customerError) {
          const mapped = mapError(customerError, "Top Sales customer names");
          return fail(mapped.error, mapped.status);
        }
        for (const customer of customers ?? []) {
          if (customer.custname) customerNames.set(customer.custno, customer.custname);
        }
      }

      if (employeeNos.length) {
        const { data: employees, error: employeeError } = await context.admin
          .from("employee")
          .select("empno, firstname, lastname")
          .eq("is_deleted", false)
          .in("empno", employeeNos);
        if (employeeError) {
          const mapped = mapError(employeeError, "Top Sales employee names");
          return fail(mapped.error, mapped.status);
        }
        for (const employee of employees ?? []) {
          const name = [employee.firstname, employee.lastname].filter(Boolean).join(" ");
          if (name) employeeNames.set(employee.empno, name);
        }
      }

      rows = rows.map((row) => ({
        ...row,
        customerName: row.custno ? customerNames.get(row.custno) ?? null : null,
        employeeName: row.empno ? employeeNames.get(row.empno) ?? null : null,
      }));
    }

    return NextResponse.json({ report, from, to, topN, rows }, { headers: noStore });
  }

  const query = (params.get("q") ?? "").trim();
  if (query.length > 100) return fail("Search text is too long.", 400);

  if (report === "product_master_list") {
    const asOf = params.get("asOf") ?? "";
    if (!isIsoDate(asOf)) return fail("Enter a valid as-of date.", 400);
    const { data, error } = await context.session.rpc("report_product_master_list", {
      p_as_of: asOf,
    });
    if (error) {
      const mapped = mapError(error, "Product Master List report");
      return fail(mapped.error, mapped.status);
    }
    return NextResponse.json({
      report,
      asOf,
      rows: filterBySearch((data ?? []) as Record<string, unknown>[], query, ["prodcode", "description"]),
    }, { headers: noStore });
  }

  if (report === "active_employees") {
    const asOf = params.get("asOf") ?? "";
    if (!isIsoDate(asOf)) return fail("Enter a valid as-of date.", 400);
    const { data, error } = await context.session.rpc("report_active_employees", {
      p_as_of: asOf,
      p_empno: null,
    });
    if (error) {
      const mapped = mapError(error, "Active Employees report");
      return fail(mapped.error, mapped.status);
    }
    return NextResponse.json({
      report,
      asOf,
      canViewJobHistory: hasRight(context, "view_job_history"),
      rows: filterBySearch((data ?? []) as Record<string, unknown>[], query, ["empno", "firstname", "lastname"]),
    }, { headers: noStore });
  }

  if (report === "all_employees") {
    const asOf = params.get("asOf") ?? "";
    const status = params.get("status") ?? "active";
    if (!isIsoDate(asOf)) return fail("Enter a valid as-of date.", 400);
    if (!["active", "separated", "inactive", "all"].includes(status)) return fail("Choose a valid employee status.", 400);
    const canViewInactive = hasRight(context, "delete_employee");
    if (status === "inactive" && !canViewInactive) {
      return fail("ACCESS DENIED: you need delete-employee access to view inactive Employees.", 403);
    }

    const { data, error } = await context.session.rpc("report_all_employees", {
      p_as_of: asOf,
      p_empno: null,
    });
    if (error) {
      const mapped = mapError(error, "All Employees report");
      return fail(mapped.error, mapped.status);
    }
    const rows = filterBySearch((data ?? []) as Array<Record<string, unknown> & {
      is_deleted: boolean;
      sepdate: string | null;
    }>, query, ["empno", "firstname", "lastname"])
      .filter((row) => status === "all" || employeeReportStatus(row, asOf) === status);
    return NextResponse.json({
      report,
      asOf,
      status,
      canViewInactive,
      canViewJobHistory: hasRight(context, "view_job_history"),
      rows,
    }, { headers: noStore });
  }

  const employeeNo = (params.get("empno") ?? "").trim().toUpperCase();
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  if (!/^[A-Z0-9_-]{1,5}$/.test(employeeNo)) {
    return fail("Choose an employee before running Job History.", 400);
  }
  if (!isIsoDate(from) || !isIsoDate(to)) return fail("Enter valid start and end dates.", 400);
  if (from > to) return fail("The start date must be on or before the end date.", 400);

  const { data, error } = await context.session.rpc("report_employee_job_history", {
    p_empno: employeeNo,
    p_from: from,
    p_to: to,
  });
  if (error) {
    const mapped = mapError(error, "Employee Job History report");
    return fail(mapped.error, mapped.status);
  }
  return NextResponse.json({
    report,
    employeeNo,
    from,
    to,
    canViewJobHistory: true,
    rows: data ?? [],
  }, { headers: noStore });
}
