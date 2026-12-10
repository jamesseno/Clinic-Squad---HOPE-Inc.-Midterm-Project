import { NextResponse } from "next/server";
import { getSprint2ApiContext, hasRight, mapBusinessDatabaseError } from "@/lib/sprint2-api";

const headers = { "Cache-Control": "no-store" };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

export async function GET(request: Request) {
  const context = await getSprint2ApiContext("orders");
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "view_payment")) return fail("You cannot view payment balances.", 403);

  const params = new URL(request.url).searchParams;
  const query = (params.get("q") ?? "").trim();
  const page = Number(params.get("page") ?? 1);
  const size = Number(params.get("size") ?? 10);
  if (query.length > 100 || !Number.isSafeInteger(page) || page < 1 || page > 1_000_000 || ![10, 25, 50].includes(size)) {
    return fail("Check the search or page number.", 400);
  }

  const offset = (page - 1) * size;
  const { data, count, error } = await context.session.rpc("list_customer_balances", { p_query: query }, { count: "exact" })
    .order("custno")
    .range(offset, offset + size - 1);
  if (error) {
    if (error.code === "PGRST103") return fail("This page no longer has records.", 416);
    const mapped = mapBusinessDatabaseError(error, "customer balances");
    return fail(mapped.error, mapped.status);
  }

  return NextResponse.json({ rows: data ?? [], total: count ?? 0 }, { headers });
}
