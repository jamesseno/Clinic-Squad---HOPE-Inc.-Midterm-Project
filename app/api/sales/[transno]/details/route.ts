import { NextResponse } from "next/server";
import { getSprint2ApiContext, hasRight, isManager } from "@/lib/sprint2-api";
import { validateSaleDetailInput } from "@/lib/sprint2-validation";
import { mapSalesDetailDatabaseError } from "@/lib/sales-detail-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;
type SaleDetailRouteContext = { params: Promise<{ transno: string }> };

interface SaleDetailPageRow {
  transno: string;
  salesdate: string | null;
  custno: string | null;
  custname: string | null;
  empno: string | null;
  firstname: string | null;
  lastname: string | null;
  prodcode: string | null;
  proddesc: string | null;
  quantity: number | null;
  unit_price: number | string | null;
  line_amount: number | string | null;
  transaction_total: number | string | null;
}

interface SaleProductOption {
  prodcode: string;
  proddesc: string | null;
}

function fail(error: string, status: number, fieldErrors?: Record<string, string>) {
  return NextResponse.json(fieldErrors ? { error, fieldErrors } : { error }, {
    status,
    headers: noStore,
  });
}

function mapError(error: { code?: string; message?: string }, operation: string) {
  return mapSalesDetailDatabaseError(error, operation);
}

function currentPermissions(context: Awaited<ReturnType<typeof getSprint2ApiContext>>) {
  if (!context.ok) return null;
  const manager = isManager(context.access);
  const viewPayments = hasRight(context, "view_payment");
  const payments = {
    view: viewPayments,
    add: hasRight(context, "add_payment"),
    ...(manager && viewPayments ? { history: true } : {}),
  };
  return {
    view: hasRight(context, "view_sale_detail"),
    add: hasRight(context, "add_sale_detail"),
    edit: hasRight(context, "edit_sale_detail"),
    delete: hasRight(context, "delete_sale_detail"),
    viewAmounts: hasRight(context, "view_sale_detail"),
    ...(manager && hasRight(context, "view_sale_detail") ? { lineHistory: true } : {}),
    ...(hasRight(context, "edit_sale") ? { editHeader: true } : {}),
    ...(payments.view || payments.add ? { payments } : {}),
  };
}

async function parsePayload(request: Request) {
  try {
    return { ok: true as const, payload: await request.json() };
  } catch {
    return { ok: false as const };
  }
}

export async function GET(
  request: Request,
  context: SaleDetailRouteContext,
) {
  const apiContext = await getSprint2ApiContext("orders");
  if (!apiContext.ok) return fail(apiContext.error, apiContext.status);

  const { transno } = await context.params;
  const url = new URL(request.url);
  const mode = url.searchParams.get("mode");
  if (mode === "products") {
    const permissions = currentPermissions(apiContext)!;
    if (!permissions.add && !permissions.edit) {
      return fail("You cannot load Sale Detail Product options.", 403);
    }
    const currentProdcode = url.searchParams.get("currentProdcode");
    const search = (url.searchParams.get("search") ?? "").trim();
    if (search.length > 100 || (currentProdcode !== null && (
      currentProdcode.trim() === "" || currentProdcode.trim().length > 6
    ))) {
      return fail("Product search or code is too long.", 400);
    }
    if (currentProdcode !== null && !permissions.edit) {
      return fail("Editing a Product requires Edit Sale Detail access.", 403);
    }

    const { data, error } = await apiContext.session.rpc("sales_detail_product_options", {
      p_transno: transno,
      p_search: search || null,
      p_current_prodcode: currentProdcode,
      p_limit: 100,
      p_offset: 0,
    });
    if (error) {
      const mapped = mapError(error, "Sale Detail Product options");
      return fail(mapped.error, mapped.status);
    }
    return NextResponse.json({ products: (data ?? []) as SaleProductOption[] }, { headers: noStore });
  }
  if (mode !== null || [...url.searchParams.keys()].length > 0) {
    return fail("Unsupported Sale Detail query.", 400);
  }

  const permissions = currentPermissions(apiContext)!;
  if (!permissions.view && !permissions.add && !permissions.edit && !permissions.delete && !permissions.payments && !permissions.editHeader) {
    return fail("You do not have Sale Detail access.", 403);
  }
  if (!permissions.view) {
    if (!permissions.editHeader) {
      return NextResponse.json({ sale: null, lines: [], permissions }, { headers: noStore });
    }
    const { data, error } = await apiContext.session.rpc("sale_header_for_edit", { p_transno: transno });
    if (error) {
      const mapped = mapError(error, "Sale header read");
      return fail(mapped.error, mapped.status);
    }
    if (!data?.[0]) return fail("Sale not found or inactive.", 404);
    return NextResponse.json({ sale: data[0], lines: [], permissions }, { headers: noStore });
  }

  const { data, error } = await apiContext.session.rpc("sales_detail_page_with_amounts", {
    p_transno: transno,
  });
  if (error) {
    const mapped = mapError(error, "Sale Detail read");
    return fail(mapped.error, mapped.status);
  }

  const rows = (data ?? []) as SaleDetailPageRow[];
  const first = rows[0];
  if (!first?.transno) return fail("Sale not found or inactive.", 404);
  const lines = rows.flatMap((row) => row.prodcode ? [{
    prodcode: row.prodcode,
    proddesc: row.proddesc,
    quantity: row.quantity,
    unit_price: row.unit_price,
    line_amount: row.line_amount,
  }] : []);
  return NextResponse.json(
    {
      sale: {
        transno: first.transno,
        salesdate: first.salesdate,
        custno: first.custno,
        custname: first.custname,
        empno: first.empno,
        firstname: first.firstname,
        lastname: first.lastname,
      },
      lines,
      transactionTotal: first.transaction_total,
      permissions,
    },
    { headers: noStore },
  );
}

export async function POST(
  request: Request,
  context: SaleDetailRouteContext,
) {
  const apiContext = await getSprint2ApiContext("orders");
  if (!apiContext.ok) return fail(apiContext.error, apiContext.status);
  if (!hasRight(apiContext, "add_sale_detail")) {
    return fail("You cannot add Sale Detail.", 403);
  }

  const parsed = await parsePayload(request);
  if (!parsed.ok) return fail("Request body must be valid JSON.", 400);
  const validation = validateSaleDetailInput(parsed.payload);
  if (!validation.ok) return fail(validation.error, 400, validation.fieldErrors);

  const { transno } = await context.params;
  const { prodcode, quantity } = validation.value;
  const { data, error } = await apiContext.session.rpc("add_sale_detail", {
    p_transno: transno,
    p_prodcode: prodcode,
    p_quantity: quantity,
  });
  if (error) {
    const mapped = mapError(error, "Sale Detail add");
    return fail(mapped.error, mapped.status);
  }

  const detail = (data as Array<{ transno?: string; prodcode?: string }> | null)?.[0];
  if (!detail?.transno || !detail.prodcode) {
    return fail("The database did not confirm the Sale Detail.", 503);
  }
  return NextResponse.json({ detail }, { status: 201, headers: noStore });
}
