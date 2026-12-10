import { NextResponse } from "next/server";
import { getSprint2ApiContext, hasRight, mapBusinessDatabaseError } from "@/lib/sprint2-api";
import { validateSaleHeaderInput } from "@/lib/sprint2-validation";
import { setSaleDeleted } from "@/lib/sales-lifecycle-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ transno: string }> },
) {
  const { transno } = await context.params;
  return setSaleDeleted(transno, true);
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ transno: string }> },
) {
  const { transno } = await context.params;
  return setSaleDeleted(transno, false);
}

export async function PATCH(request: Request, context: { params: Promise<{ transno: string }> }) {
  const access = await getSprint2ApiContext("orders");
  const headers = { "Cache-Control": "no-store" };
  const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
  if (!access.ok) return fail(access.error, access.status);
  if (!hasRight(access, "edit_sale")) return fail("You cannot edit sales.", 403);

  const { transno } = await context.params;
  if (!/^[A-Za-z0-9_-]{1,8}$/.test(transno)) return fail("Enter a valid transaction number.", 400);
  let payload: unknown;
  try { payload = await request.json(); } catch { return fail("Request body must be valid JSON.", 400); }
  const validation = validateSaleHeaderInput(payload, false);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error, fieldErrors: validation.fieldErrors }, { status: 400, headers });
  }

  const { salesdate, custno, empno } = validation.value;
  const { error } = await access.session.rpc("edit_sale_header", {
    p_transno: transno, p_salesdate: salesdate, p_custno: custno, p_empno: empno,
  });
  if (error?.code === "P0002") return fail("Sale not found or inactive.", 404);
  if (error?.code === "23503" || error?.code === "23514" || error?.code === "22023") {
    return fail(error.message, error.code === "22023" ? 400 : 409);
  }
  if (error) {
    const mapped = mapBusinessDatabaseError(error, "sale header edit");
    return fail(mapped.error, mapped.status);
  }
  return NextResponse.json({ updated: true }, { headers });
}
