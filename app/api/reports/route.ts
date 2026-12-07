import { NextResponse } from "next/server";
import { reports } from "@/lib/reports";
import { getSprint2ApiContext, hasRight, mapBusinessDatabaseError } from "@/lib/sprint2-api";

const headers = { "Cache-Control": "no-store" };
const pageSize = 100;

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers });
}

function isDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function GET(request: Request) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);

  const allowed = reports.filter((report) => hasRight(context, report.id)
    && (report.filter !== "employee" || hasRight(context, "view_job_history")));
  const query = new URL(request.url).searchParams;
  const reportId = query.get("report");
  if (reportId === null) {
    return NextResponse.json({
      reports: allowed.map((report) => report.id),
      showEmployeeStatus: hasRight(context, "delete_employee"),
    }, { headers });
  }

  const report = allowed.find(({ id }) => id === reportId);
  if (!report) return fail("You do not have access to this report.", 403);

  const args: Record<string, string | number> = {};
  if (report.filter === "ranking") {
    const from = query.get("from") ?? "";
    const to = query.get("to") ?? "";
    const top = Number(query.get("top") ?? 10);
    if ((from && !isDate(from)) || (to && !isDate(to)) || (from && to && from > to)) {
      return fail("Enter a valid date range, with the start date first.", 400);
    }
    if (!Number.isInteger(top) || top < 1 || top > 100) {
      return fail("Top N must be a whole number from 1 to 100.", 400);
    }
    if (from) args.p_from = from;
    if (to) args.p_to = to;
    args.p_top_n = top;
  } else if (report.filter === "asOf") {
    const asOf = query.get("asOf");
    if (asOf) {
      if (!isDate(asOf)) return fail("Enter a valid as-of date.", 400);
      args.p_as_of = asOf;
    }
  } else {
    const employee = query.get("employee")?.trim();
    if (!employee || employee.length > 5) return fail("Enter an employee number of up to 5 characters.", 400);
    args.p_empno = employee;
  }

  const page = Number(query.get("page") ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > Math.floor(2_147_483_647 / pageSize)) {
    return fail("Enter a valid report page.", 400);
  }
  const offset = (page - 1) * pageSize;
  const { data, count, error } = await context.session
    .rpc(`report_${report.id}`, args, { count: "exact" })
    .range(offset, offset + pageSize - 1);
  if (error) {
    if (error.code === "PGRST103" && page > 1) {
      return fail("This report page is no longer available. Run the report again.", 409);
    }
    const mapped = mapBusinessDatabaseError(error, `report ${report.id}`);
    return fail(mapped.status === 500 ? "Could not run the report." : mapped.error, mapped.status);
  }

  return NextResponse.json({ rows: data ?? [], total: count ?? (data?.length ?? 0), pageSize }, { headers });
}
