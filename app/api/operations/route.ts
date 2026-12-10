import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const headers = { "Cache-Control": "no-store" };

function reply(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers });
}

function databaseError(error: { code?: string; message: string }) {
  switch (error.code) {
    case "42501":
      return reply({ error: error.message }, 403);
    case "22007":
    case "22008":
    case "22023":
    case "22P02":
    case "23514":
      return reply({ error: error.message }, 400);
    case "23503":
    case "23505":
    case "P0001":
    case "P0002":
      return reply({ error: "A related record is missing, already exists, or prevents this change." }, 409);
    case "PGRST202":
      return reply({ error: "The Operations database migration has not been applied." }, 503);
    default:
      console.error("Operations database request failed:", error.code, error.message);
      return reply({ error: "Could not complete the Operations request." }, 500);
  }
}

export async function GET(request: Request) {
  const session = await createClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return reply({ error: "Sign in to continue." }, 401);

  const params = new URL(request.url).searchParams;
  if (params.has("deliveryOrder")) {
    const offset = Number(params.get("offset") ?? 0);
    if (!Number.isInteger(offset) || offset < 0 || offset > 2147483647) {
      return reply({ error: "Invalid delivery history page." }, 400);
    }
    const { data, error } = await session.rpc("workspace_purchase_deliveries", {
      p_order: params.get("deliveryOrder"),
      p_offset: offset,
    });
    if (error?.code === "P0002") return reply({ error: "Purchase order not found." }, 404);
    if (error?.code === "PGRST202") return reply({ error: "The delivery history migration has not been applied." }, 503);
    return error ? databaseError(error) : reply(data);
  }
  const { data, error } = await session.rpc("workspace_operations", {
    p_from: params.get("from"),
    p_to: params.get("to"),
    p_search: params.get("search") ?? "",
    p_unpaid: params.get("unpaid") === "true",
  });
  if (error) return databaseError(error);
  if (params.get("suggest") === "true") {
    const orders = data?.canStock && Array.isArray(data.inventory)
      ? await session.rpc("workspace_purchase_orders", { p_search: params.get("search") ?? "" })
      : null;
    return reply({
      inventory: data?.inventory,
      sales: data?.sales,
      customers: data?.customers,
      accounts: data?.accounts,
      purchaseOrders: orders?.data ?? null,
    });
  }
  if (!Array.isArray(data?.inventory)) return reply(data);

  const [lowStock, purchaseOrders] = await Promise.all([
    session.rpc("workspace_low_stock"),
    data.canStock ? session.rpc("workspace_purchase_orders", { p_search: params.get("search") ?? "" }) : null,
  ]);
  if (lowStock.error) {
    console.error("Low stock lookup failed:", lowStock.error.code, lowStock.error.message);
  }
  if (purchaseOrders?.error) {
    console.error("Purchase order lookup failed:", purchaseOrders.error.code, purchaseOrders.error.message);
  }
  return reply({
    ...data,
    lowStock: lowStock.error ? null : lowStock.data,
    purchaseOrders: purchaseOrders && !purchaseOrders.error ? purchaseOrders.data : null,
    purchaseOrdersError: purchaseOrders?.error?.code === "PGRST202"
      ? "The Purchase Orders migration needs to be applied in Supabase."
      : null,
  });
}

export async function POST(request: Request) {
  const input: unknown = await request.json().catch(() => null);
  if (!input || typeof input !== "object" || !("action" in input)) {
    return reply({ error: "An Operations action is required." }, 400);
  }
  const body = input as Record<string, unknown>;
  const session = await createClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return reply({ error: "Sign in to continue." }, 401);

  let result;
  switch (body.action) {
    case "movement":
      result = await session.rpc("record_inventory_movement", {
        p_product: body.reference, p_kind: body.kind, p_quantity: body.quantity,
        p_reorder: body.reorder, p_note: body.note,
      });
      break;
    case "createPurchaseOrder":
      result = await session.rpc("create_inventory_purchase_order", {
        p_order: body.id, p_product: body.reference, p_supplier: body.supplier, p_quantity: body.quantity,
      });
      break;
    case "receivePurchaseOrder":
      result = await session.rpc("receive_inventory_purchase_order", {
        p_order: body.id, p_receipt: body.receipt, p_quantity: body.quantity,
      });
      break;
    case "closePurchaseOrder":
      result = await session.rpc("close_inventory_purchase_order", {
        p_order: body.id, p_status: body.status,
      });
      break;
    case "request":
      result = await session.rpc("request_workspace_approval", {
        p_kind: body.kind, p_reference: body.reference, p_reason: body.reason,
        p_date: body.date || null, p_price: body.price || null,
      });
      break;
    case "review":
      if (typeof body.approve !== "boolean") return reply({ error: "Choose Approve or Reject." }, 400);
      result = await session.rpc("review_workspace_approval", {
        p_request: body.id, p_approve: body.approve,
      });
      break;
    case "offboard":
      result = await session.rpc("offboard_employee_account", {
        p_account: body.account, p_departure: body.date, p_employee: body.employee || null,
      });
      break;
    default:
      return reply({ error: "Unknown Operations action." }, 400);
  }
  return result.error ? databaseError(result.error) : reply({ ok: true });
}
