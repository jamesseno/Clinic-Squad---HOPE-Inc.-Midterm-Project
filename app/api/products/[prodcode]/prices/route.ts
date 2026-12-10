import { NextResponse } from "next/server";
import { collectPages } from "@/lib/collect-pages";
import { productView } from "@/lib/product-api";
import { canReadPrices, getSprint2ApiContext, hasRight, isManager, mapBusinessDatabaseError } from "@/lib/sprint2-api";
import { validatePriceInput } from "@/lib/sprint2-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

interface RouteContext {
  params: Promise<{ prodcode: string }>;
}

function fail(error: string, status: number, fieldErrors?: Record<string, string>) {
  return NextResponse.json(fieldErrors ? { error, fieldErrors } : { error }, {
    status,
    headers: noStore,
  });
}

export async function GET(request: Request, route: RouteContext) {
  const { prodcode } = await route.params;
  const context = await getSprint2ApiContext("pricing");
  if (!context.ok) return fail(context.error, context.status);
  if (!canReadPrices(context.access)) return fail("You do not have Price access.", 403);

  const includeDeleted = new URL(request.url).searchParams.get("includeDeleted") === "true";
  const showMetadata = isManager(context.access);
  const canViewDeleted = showMetadata && hasRight(context, "delete_price");
  if (includeDeleted && !canViewDeleted) {
    return fail("Only managers with the delete-price right may view deleted prices.", 403);
  }

  const { data: product, error: productError } = await context.admin
    .from("product")
    .select("prodcode, is_deleted")
    .eq("prodcode", prodcode)
    .maybeSingle();

  if (productError) {
    const mapped = mapBusinessDatabaseError(productError, "price product lookup");
    return fail(mapped.error, mapped.status);
  }
  if (!product || (product.is_deleted && !(showMetadata && hasRight(context, "delete_product")))) return fail("Product not found.", 404);

  const priceQuery = context.admin
    .from("pricehist")
    .select("prodcode, effdate, unitprice, is_deleted, stamp")
    .eq("prodcode", prodcode)
    .order("effdate", { ascending: false });
  if (!includeDeleted) priceQuery.eq("is_deleted", false);
  const { data, error } = await collectPages((first, last) => priceQuery.range(first, last));

  if (error) {
    const mapped = mapBusinessDatabaseError(error, "price history list");
    return fail(mapped.error, mapped.status);
  }

  return NextResponse.json(
    {
      prices: (data ?? []).map((row) => productView(context.access, row)),
      permissions: {
        showMetadata,
        canViewDeleted,
        addPrice: !product.is_deleted && hasRight(context, "add_price"),
        editPrice: hasRight(context, "edit_price"),
        deletePrice: hasRight(context, "delete_price"),
      },
    },
    { headers: noStore },
  );
}

export async function POST(request: Request, route: RouteContext) {
  const { prodcode } = await route.params;
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return fail("Request body must be valid JSON.", 400);
  }

  const context = await getSprint2ApiContext("pricing");
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "add_price")) return fail("You cannot add prices.", 403);

  const validation = validatePriceInput(payload);
  if (!validation.ok) return fail(validation.error, 400, validation.fieldErrors);

  const { data: product, error: productError } = await context.admin
    .from("product")
    .select("prodcode")
    .eq("prodcode", prodcode)
    .eq("is_deleted", false)
    .maybeSingle();

  if (productError) {
    const mapped = mapBusinessDatabaseError(productError, "price product lookup");
    return fail(mapped.error, mapped.status);
  }
  if (!product) return fail("Active product not found.", 404);

  const { data, error } = await context.session
    .from("pricehist")
    .insert({ prodcode, ...validation.value })
    .select("prodcode, effdate, unitprice, is_deleted, stamp")
    .single();

  if (error) {
    const mapped = mapBusinessDatabaseError(error, "price creation");
    return fail(mapped.error, mapped.status);
  }

  return NextResponse.json({ price: productView(context.access, data) }, { status: 201, headers: noStore });
}
