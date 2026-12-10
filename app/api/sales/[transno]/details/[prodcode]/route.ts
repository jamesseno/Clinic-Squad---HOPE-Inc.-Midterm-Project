import { NextResponse } from "next/server";
import { getSprint2ApiContext, hasRight } from "@/lib/sprint2-api";
import { validateSaleDetailInput } from "@/lib/sprint2-validation";
import { mapSalesDetailDatabaseError } from "@/lib/sales-detail-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;
type SaleDetailLineRouteContext = {
  params: Promise<{ transno: string; prodcode: string }>;
};

function fail(error: string, status: number, fieldErrors?: Record<string, string>) {
  return NextResponse.json(fieldErrors ? { error, fieldErrors } : { error }, {
    status,
    headers: noStore,
  });
}

function mapError(error: { code?: string; message?: string }, operation: string) {
  return mapSalesDetailDatabaseError(error, operation);
}

async function parsePayload(request: Request) {
  try {
    return { ok: true as const, payload: await request.json() };
  } catch {
    return { ok: false as const };
  }
}

export async function PATCH(
  request: Request,
  context: SaleDetailLineRouteContext,
) {
  const apiContext = await getSprint2ApiContext("orders");
  if (!apiContext.ok) return fail(apiContext.error, apiContext.status);
  if (!hasRight(apiContext, "edit_sale_detail")) {
    return fail("You cannot edit Sale Detail.", 403);
  }

  const parsed = await parsePayload(request);
  if (!parsed.ok) return fail("Request body must be valid JSON.", 400);
  const validation = validateSaleDetailInput(parsed.payload);
  if (!validation.ok) return fail(validation.error, 400, validation.fieldErrors);

  const { transno, prodcode: currentProdcode } = await context.params;
  const { prodcode, quantity } = validation.value;
  const { data, error } = await apiContext.session.rpc("edit_sale_detail", {
    p_transno: transno,
    p_current_prodcode: currentProdcode,
    p_prodcode: prodcode,
    p_quantity: quantity,
  });
  if (error) {
    const mapped = mapError(error, "Sale Detail edit");
    return fail(mapped.error, mapped.status);
  }

  const detail = (data as Array<{ transno?: string; prodcode?: string }> | null)?.[0];
  if (!detail?.transno || !detail.prodcode) {
    return fail("The database did not confirm the Sale Detail.", 503);
  }
  return NextResponse.json({ detail }, { headers: noStore });
}

export async function DELETE(
  _request: Request,
  context: SaleDetailLineRouteContext,
) {
  const apiContext = await getSprint2ApiContext("orders");
  if (!apiContext.ok) return fail(apiContext.error, apiContext.status);
  if (!hasRight(apiContext, "delete_sale_detail")) {
    return fail("You cannot delete Sale Detail.", 403);
  }

  const { transno, prodcode } = await context.params;
  const { error } = await apiContext.session.rpc("delete_sale_detail", {
    p_transno: transno,
    p_prodcode: prodcode,
  });
  if (error) {
    const mapped = mapError(error, "Sale Detail delete");
    return fail(mapped.error, mapped.status);
  }
  return new Response(null, { status: 204, headers: noStore });
}
