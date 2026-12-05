import { NextResponse } from "next/server";
import { getSprint2ApiContext, mapBusinessDatabaseError } from "@/lib/sprint2-api";
import { canReadAuditLog, mapAuditReadError } from "@/lib/audit-access";
import { escapeAuditActorPattern, parseAuditFilters } from "@/lib/audit-filters";
import { diffAuditValues } from "@/lib/audit-diff";

export const runtime = "nodejs";

const pageSize = 100;
const noStore = { "Cache-Control": "no-store" } as const;

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

export async function GET(request: Request) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!canReadAuditLog(context.access.roleCode)) {
    return fail("Audit history is available only to Superadmins.", 403);
  }

  const parsed = parseAuditFilters(new URL(request.url).searchParams);
  if (!parsed.ok) return fail(parsed.error, 400);

  const { from, to, action, table, actor, page } = parsed.filters;
  const start = (page - 1) * pageSize;
  let query = context.session
    .from("audit_log_superadmin")
    .select("audit_id, table_name, action, record_key, old_values, new_values, action_by, action_at")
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
  if (table) query = query.eq("table_name", table);
  if (actor) query = query.ilike("action_by", `%${escapeAuditActorPattern(actor)}%`);

  const { data, error } = await query;
  if (error) {
    const auditError = mapAuditReadError(error);
    if (auditError) return fail(auditError.error, auditError.status);
    const mapped = mapBusinessDatabaseError(error, "audit log list");
    return fail(mapped.error, mapped.status);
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
