import { NextResponse } from "next/server";
import { hasAnyBusinessRight } from "@/lib/business-access";
import { getSprint2ApiContext, hasRight, isManager, mapBusinessDatabaseError } from "@/lib/sprint2-api";
import { departmentColumns, departmentSaved } from "@/lib/department-api";
import { departmentListRights } from "@/lib/workspace-navigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

export async function GET(request: Request) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasAnyBusinessRight(context.access, departmentListRights))
    return fail("You do not have Department access.", 403);

  const url = new URL(request.url);
  const includeDeleted = url.searchParams.get("includeDeleted") === "true";
  const showMetadata = isManager(context.access);
  const canViewDeleted = showMetadata && hasRight(context, "delete_department");
  if (includeDeleted && !canViewDeleted)
    return fail("You need the delete-department right to view deleted departments.", 403);

  const list = context.admin
    .from("department")
    .select("deptcode, deptname, is_deleted, stamp")
    .order("deptcode", { ascending: true })
    .limit(200);
  if (!includeDeleted) list.eq("is_deleted", false);
  const { data, error } = await list;

  if (error) {
    const mapped = mapBusinessDatabaseError(error, "department list");
    return fail(mapped.error, mapped.status);
  }

  const query = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const departments = (data ?? []).filter((row) => {
    if (!query) return true;
    return [row.deptcode, row.deptname].some((v) => v?.toLowerCase().includes(query));
  });

  return NextResponse.json(
    {
      departments: showMetadata ? departments : departments.map(({ deptcode, deptname }) => ({ deptcode, deptname })),
      permissions: {
        add: hasRight(context, "add_department"),
        edit: hasRight(context, "edit_department"),
        delete: hasRight(context, "delete_department"),
        showMetadata,
        canViewDeleted,
        canRestore: canViewDeleted && includeDeleted,
      },
    },
    { headers: noStore },
  );
}

export async function POST(request: Request) {
  let payload: unknown;
  try { payload = await request.json(); } catch { return fail("Request body must be valid JSON.", 400); }

  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "add_department")) return fail("You cannot add departments.", 403);

  if (!payload || typeof payload !== "object") return fail("Enter a department code and name.", 400);
  const body = payload as Record<string, unknown>;
  const deptcode = typeof body.deptcode === "string" ? body.deptcode.trim().toUpperCase() : "";
  const deptname = typeof body.deptname === "string" ? body.deptname.trim() : "";
  if (!deptcode || deptcode.length > 3) return fail("Department code must be 1-3 characters.", 400);
  if (!deptname || deptname.length > 20) return fail("Department name must be 1-20 characters.", 400);

  const { data, error } = await context.session
    .from("department")
    .insert({ deptcode, deptname })
    .select(departmentColumns)
    .single();

  if (error) {
    const mapped = mapBusinessDatabaseError(error, "department creation");
    return fail(mapped.error, mapped.status);
  }
  return departmentSaved(context, data, 201);
}
