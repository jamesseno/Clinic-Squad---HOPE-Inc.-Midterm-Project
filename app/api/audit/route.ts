import { NextResponse } from "next/server";
import { getSprint2ApiContext, mapBusinessDatabaseError } from "@/lib/sprint2-api";
import { canReadAuditLog, mapAuditReadError } from "@/lib/audit-access";
import { escapeAuditActorPattern, parseAuditFilters } from "@/lib/audit-filters";
import { diffAuditValues } from "@/lib/audit-diff";
import { jobCodePattern, loadJobOptions } from "@/lib/job-filters";

export const runtime = "nodejs";

const defaultPageSize = 100;
const noStore = { "Cache-Control": "no-store" } as const;

type AuditRow = {
  audit_id: number | string;
  table_name: string;
  action: string;
  action_at: string;
  action_by: string;
  actor_role?: string | null;
  department_code?: string | null;
  job_code?: string | null;
  record_key?: string | null;
  old_values?: unknown;
  new_values?: unknown;
};

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

export async function GET(request: Request) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!canReadAuditLog(context.access.roleCode)) {
    return fail("Audit history is available only to Superadmins.", 403);
  }

  const params = new URL(request.url).searchParams;
  const suggestionField = params.get("suggest");
  if (suggestionField !== null && suggestionField !== "table" && suggestionField !== "actor") {
    return fail("Unsupported audit suggestion field.", 400);
  }
  const department = params.get("department") ?? "";
  const job = params.get("job") ?? "";
  if (job && !jobCodePattern.test(job)) return fail("Choose a valid audit job.", 400);
  const pageSize = suggestionField ? defaultPageSize : Number(params.get("size") ?? defaultPageSize);
  if ((department && !/^[\w-]{1,3}$/.test(department)) || ![10,25,50,defaultPageSize].includes(pageSize)) {
    return fail("Choose a valid audit department and page size.", 400);
  }
  const requestedPage = params.get("page");
  // Keep legacy callers' validation and allow numbered navigation on larger lists.
  if (params.has("size") && requestedPage !== null) params.delete("page");
  const parsed = parseAuditFilters(params);
  if (!parsed.ok) return fail(parsed.error, 400);

  const { from, to, action, table, actor } = parsed.filters;
  const page = params.has("size") && requestedPage !== null ? Number(requestedPage) : parsed.filters.page;
  if (!Number.isSafeInteger(page) || page < 1 || page > Math.floor(2147483647 / pageSize)) {
    return fail("Choose a valid audit page.", 400);
  }
  const start = suggestionField ? 0 : (page - 1) * pageSize;
  let query = context.session
    .from("audit_log_superadmin")
    .select(suggestionField
      ? "audit_id, table_name, action, action_by, action_at"
      : "audit_id, table_name, action, record_key, old_values, new_values, action_by, action_at, actor_role, department_code, job_code",
      suggestionField ? {} : { count:"exact" })
    .order("action_at", { ascending: false })
    .order("audit_id", { ascending: false })
    .range(start, start + pageSize - 1);

  if (department) query = query.eq("department_code",department);
  if (job) query = query.eq("job_code", job);

  if (from) query = query.gte("action_at", `${from}T00:00:00.000Z`);
  if (to) {
    const endExclusive = new Date(`${to}T00:00:00.000Z`);
    endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
    query = query.lt("action_at", endExclusive.toISOString());
  }
  if (action) query = query.eq("action", action);
  if (table) {
    query = suggestionField === "table"
      ? query.ilike("table_name", `%${escapeAuditActorPattern(table)}%`)
      : query.eq("table_name", table);
  }
  if (actor) query = query.ilike("action_by", `%${escapeAuditActorPattern(actor)}%`);

  const { data, error, count } = await query.overrideTypes<AuditRow[], { merge: false }>();
  if (error) {
    const auditError = mapAuditReadError(error);
    if (auditError) return fail(auditError.error, auditError.status);
    const mapped = mapBusinessDatabaseError(error, "audit log list");
    return fail(mapped.error, mapped.status);
  }

  if (suggestionField) {
    const suggestions = new Map<string, { id: string; label: string; value: string; detail: string }>();
    for (const entry of data ?? []) {
      const value = suggestionField === "table" ? entry.table_name : entry.action_by;
      if (!value || value.length > (suggestionField === "table" ? 30 : 50) || suggestions.has(value)) continue;
      const context = suggestionField === "table" ? entry.action_by : entry.table_name;
      suggestions.set(value, { id: value, label: value, value, detail: `${context} · ${entry.action}` });
      if (suggestions.size === 8) break;
    }
    return NextResponse.json({ suggestions: [...suggestions.values()] }, { headers: noStore });
  }

  const [departments, jobOptions] = await Promise.all([
    context.admin.from("department").select("deptcode,deptname").eq("is_deleted",false).order("deptname"),
    loadJobOptions(context.admin, true),
  ]);
  if (departments.error) return fail("Could not load department filters.", 500);
  if (jobOptions.error) return fail("Could not load job filters.", 500);
  const rows = data ?? [];
  const entries = rows.slice(0, pageSize).map(({ old_values, new_values, ...entry }) => ({
    ...entry,
    changes: diffAuditValues(old_values, new_values),
  }));
  return NextResponse.json(
    {
      entries,
      page,
      pageSize,
      hasMore: page * pageSize < (count ?? 0),
      total: count ?? 0,
      departments: departments.data.map(row => ({code:row.deptcode,name:row.deptname})),
      jobs: jobOptions.jobs,
    },
    { headers: noStore },
  );
}
