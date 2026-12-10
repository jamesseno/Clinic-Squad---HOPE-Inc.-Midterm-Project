import { NextResponse } from "next/server";
import { getSprint2ApiContext, hasRight, isManager } from "@/lib/sprint2-api";
import { mapSalesDetailDatabaseError } from "@/lib/sales-detail-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };
type RouteContext = { params: Promise<{ transno: string }> };

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers });
}

async function historyAccess(request: Request, route: RouteContext) {
  const context = await getSprint2ApiContext("orders");
  if (!context.ok) return { response: fail(context.error, context.status) };
  const { transno } = await route.params;
  const kind = new URL(request.url).searchParams.get("kind");
  if (kind !== "lines" && kind !== "payments") return { response: fail("Choose sale lines or payments.", 400) };
  if (!/^[A-Za-z0-9_-]{1,8}$/.test(transno)) return { response: fail("Enter a valid transaction number.", 400) };

  const viewRight = kind === "lines" ? "view_sale_detail" : "view_payment";
  if (!isManager(context.access) || !hasRight(context, viewRight)) {
    return { response: fail("You cannot view this record history.", 403) };
  }
  const canChange = hasRight(context, kind === "lines" ? "delete_sale_detail" : "delete_payment");
  return { context, transno, kind, canChange };
}

export async function GET(request: Request, route: RouteContext) {
  const access = await historyAccess(request, route);
  if (access.response) return access.response;

  const { data, error } = await access.context.session.rpc("sale_record_history", {
    p_transno: access.transno,
    p_kind: access.kind,
  });
  if (error) {
    const mapped = mapSalesDetailDatabaseError(error, "Sale record history");
    return fail(mapped.error, mapped.status);
  }
  return NextResponse.json({ records: data ?? [], canChange: access.canChange }, { headers });
}

export async function PATCH(request: Request, route: RouteContext) {
  const access = await historyAccess(request, route);
  if (access.response) return access.response;
  if (!access.canChange) return fail("You cannot change these records.", 403);

  let payload: unknown;
  try { payload = await request.json(); } catch { return fail("Send valid record data.", 400); }
  if (!payload || typeof payload !== "object") return fail("Send valid record data.", 400);
  const { code, deleted } = payload as Record<string, unknown>;
  const codePattern = access.kind === "lines" ? /^[A-Za-z0-9_-]{1,6}$/ : /^[A-Za-z0-9_-]{1,8}$/;
  if (typeof code !== "string" || !codePattern.test(code) || typeof deleted !== "boolean"
      || (access.kind === "lines" && deleted)) {
    return fail("Enter a valid record and action.", 400);
  }

  const { error } = await access.context.session.rpc("set_sale_record_deleted", {
    p_transno: access.transno, p_kind: access.kind, p_code: code, p_deleted: deleted,
  });
  if (error?.code === "P2011") return fail("This receipt exceeds the current balance or the balance is incomplete.", 409);
  if (error?.code === "P0002") return fail("The record was not found or the sale is inactive.", 404);
  if (error?.code === "23503") return fail("Restore the product before restoring its sale line.", 409);
  if (error) {
    const mapped = mapSalesDetailDatabaseError(error, "Sale record status update");
    return fail(mapped.error, mapped.status);
  }
  return new Response(null, { status: 204, headers });
}
