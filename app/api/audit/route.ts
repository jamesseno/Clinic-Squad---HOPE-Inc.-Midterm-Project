import { NextResponse } from "next/server";
import { getSprint2ApiContext, mapBusinessDatabaseError } from "@/lib/sprint2-api";
import { canReadAuditLog, mapAuditReadError } from "@/lib/audit-access";
import { escapeAuditActorPattern, parseAuditFilters } from "@/lib/audit-filters";
import { diffAuditValues } from "@/lib/audit-diff";

export const runtime = "nodejs";

const pageSize = 100;
const noStore = { "Cache-Control": "no-store" } as const;

type AuditRow = {
  audit_id: number | string;
  table_name: string;
  action: string;
  action_at: string;
  action_by: string;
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
  const parsed = parseAuditFilters(params);
  if (!parsed.ok) return fail(parsed.error, 400);

  const { from, to, action, table, actor, page } = parsed.filters;
  const start = suggestionField ? 0 : (page - 1) * pageSize;
  let query = context.session
    .from("audit_log_superadmin")
    .select(suggestionField
      ? "audit_id, table_name, action, action_by, action_at"
      : "audit_id, table_name, action, record_key, old_values, new_values, action_by, action_at")
    .order("action_at", { ascending: false })
    .order("audit_id", { ascending: false })
    .range(start, start + pageSize);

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

  const { data, error } = await query.overrideTypes<AuditRow[], { merge: false }>();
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
      hasMore: rows.length > pageSize,
    },
    { headers: noStore },
  );
}
