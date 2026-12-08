import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const apiMockUrl = `data:text/javascript,${encodeURIComponent(`
export async function getSprint2ApiContext() { return globalThis.__salesDetailContext; }
export function isManager(access) { return access.roleCode === "admin" || access.roleCode === "superadmin"; }
export function hasRight(context, right) { return context.access.rights.has(right); }
export function mapBusinessDatabaseError(error) {
  return error.code === "42501"
    ? { status: 403, error: "You do not have permission to perform this action." }
    : { status: 500, error: "The record could not be saved." };
}
`)}`;
const validationUrl = new URL("../lib/sprint2-validation.ts", import.meta.url).href;
const salesDetailUrl = new URL("../lib/sales-detail-api.ts", import.meta.url).href;
const nextServerMockUrl = `data:text/javascript,${encodeURIComponent(
  "export const NextResponse = { json: (body, init) => Response.json(body, init) }",
)}`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/sprint2-api") return { url: apiMockUrl, shortCircuit: true };
    if (specifier === "@/lib/sprint2-validation") return { url: validationUrl, shortCircuit: true };
    if (specifier === "@/lib/sales-detail-api") return { url: salesDetailUrl, shortCircuit: true };
    if (specifier === "next/server") return { url: nextServerMockUrl, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const detailsRouteUrl = new URL("../app/api/sales/[transno]/details/route.ts", import.meta.url).href;
const detailRouteUrl = new URL("../app/api/sales/[transno]/details/[prodcode]/route.ts", import.meta.url).href;
const detailsRoute = await import(detailsRouteUrl).catch(() => null);
const detailRoute = await import(detailRouteUrl).catch(() => null);
const historyRoute = await import(new URL("../app/api/sales/[transno]/history/route.ts", import.meta.url).href);

type QueryResult = {
  data: unknown[] | null;
  error: { code?: string; message?: string } | null;
};

function makeContext(
  rights: string[],
  result: QueryResult = { data: [{ transno: "TR020001", prodcode: "P02001" }], error: null },
  roleCode = "user",
) {
  const calls: Array<{ name: string; params: unknown }> = [];
  const context = {
    ok: true,
    access: { roleCode, rights: new Set(rights) },
    session: {
      rpc: async (name: string, params: unknown) => {
        calls.push({ name, params });
        return result;
      },
    },
  };
  (globalThis as typeof globalThis & { __salesDetailContext?: unknown }).__salesDetailContext = context;
  return { context, calls };
}

function request(method: string, payload?: unknown) {
  return new Request("http://localhost/api/sales/TR020001/details", {
    method,
    headers: payload === undefined ? undefined : { "Content-Type": "application/json" },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
}

const detailsContext = { params: Promise.resolve({ transno: "TR020001" }) };
const detailContext = { params: Promise.resolve({ transno: "TR020001", prodcode: "P02001" }) };

test("Sales Detail GET returns a narrow header and active lines only with view_sale_detail", async () => {
  assert.ok(detailsRoute?.GET, "Sales Detail GET route is missing");
  const result: QueryResult = {
    data: [{
      transno: "TR020001",
      salesdate: "2026-03-15",
      custno: "C0001",
      custname: "Customer One",
      empno: "00005",
      firstname: "Employee",
      lastname: "Five",
      prodcode: "P02001",
      proddesc: "Active product",
      quantity: 2,
      unit_price: 10.25,
      line_amount: 20.5,
      transaction_total: 20.5,
    }],
    error: null,
  };
  const { calls } = makeContext(["view_sale_detail"], result);
  const response = await detailsRoute.GET(request("GET"), detailsContext);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    sale: {
      transno: "TR020001",
      salesdate: "2026-03-15",
      custno: "C0001",
      custname: "Customer One",
      empno: "00005",
      firstname: "Employee",
      lastname: "Five",
    },
    lines: [{
      prodcode: "P02001",
      proddesc: "Active product",
      quantity: 2,
      unit_price: 10.25,
      line_amount: 20.5,
    }],
    transactionTotal: 20.5,
    permissions: { view: true, add: false, edit: false, delete: false, viewAmounts: true },
  });
  assert.deepEqual(calls, [{ name: "sales_detail_page_with_amounts", params: { p_transno: "TR020001" } }]);
});

test("users without the view right receive no Sale or line data but can still use add options", async () => {
  assert.ok(detailsRoute?.GET, "Sales Detail GET route is missing");
  const { calls } = makeContext(["add_sale_detail"]);
  const response = await detailsRoute.GET(request("GET"), detailsContext);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    sale: null,
    lines: [],
    permissions: { view: false, add: true, edit: false, delete: false, viewAmounts: false },
  });
  assert.deepEqual(calls, []);
});

test("edit and delete rights stay separate from viewing saved lines", async () => {
  assert.ok(detailsRoute?.GET, "Sales Detail GET route is missing");
  const { calls } = makeContext(["edit_sale_detail", "delete_sale_detail"]);
  const response = await detailsRoute.GET(request("GET"), detailsContext);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    sale: null,
    lines: [],
    permissions: { view: false, add: false, edit: true, delete: true, viewAmounts: false },
  });
  assert.deepEqual(calls, []);
});

test("Product options are gated by Add or Edit and use the narrow RPC", async () => {
  assert.ok(detailsRoute?.GET, "Sales Detail GET route is missing");
  const { calls } = makeContext(["add_sale_detail"], {
    data: [{ prodcode: "P02006", proddesc: "Missing-price Product" }],
    error: null,
  });
  const response = await detailsRoute.GET(
    new Request("http://localhost/api/sales/TR020001/details?mode=products"),
    detailsContext,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    products: [{ prodcode: "P02006", proddesc: "Missing-price Product" }],
  });
  assert.deepEqual(calls, [{
    name: "sales_detail_product_options",
    params: {
      p_transno: "TR020001",
      p_search: null,
      p_current_prodcode: null,
      p_limit: 100,
      p_offset: 0,
    },
  }]);
});

test("edit-only Product options can target a known current line without a list read", async () => {
  assert.ok(detailsRoute?.GET, "Sales Detail GET route is missing");
  const { calls } = makeContext(["edit_sale_detail"], {
    data: [{ prodcode: "P02001", proddesc: "Current Product" }],
    error: null,
  });
  const response = await detailsRoute.GET(
    new Request("http://localhost/api/sales/TR020001/details?mode=products&currentProdcode=P02001"),
    detailsContext,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [{
    name: "sales_detail_product_options",
    params: {
      p_transno: "TR020001",
      p_search: null,
      p_current_prodcode: "P02001",
      p_limit: 100,
      p_offset: 0,
    },
  }]);
});

test("Sales Detail add route uses its right, validates payload, and calls the authenticated RPC", async () => {
  assert.ok(detailsRoute?.POST, "Sales Detail POST route is missing");
  const { calls } = makeContext(["add_sale_detail"]);
  const response = await detailsRoute.POST(request("POST", { prodcode: "pr0001", quantity: "0.00" }), detailsContext);
  assert.equal(response.status, 201);
  assert.deepEqual(calls, [{
    name: "add_sale_detail",
    params: { p_transno: "TR020001", p_prodcode: "PR0001", p_quantity: "0.00" },
  }]);
});

test("Sales Detail add route denies callers without add_sale_detail", async () => {
  assert.ok(detailsRoute?.POST, "Sales Detail POST route is missing");
  const { calls } = makeContext(["edit_sale_detail"]);
  const response = await detailsRoute.POST(request("POST", { prodcode: "PR0001", quantity: "1" }), detailsContext);
  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("Sales Detail edit route changes a line through the edit-specific RPC", async () => {
  assert.ok(detailRoute?.PATCH, "Sales Detail PATCH route is missing");
  const { calls } = makeContext(["edit_sale_detail"]);
  const response = await detailRoute.PATCH(
    request("PATCH", { prodcode: "PR0002", quantity: null }),
    detailContext,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [{
    name: "edit_sale_detail",
    params: {
      p_transno: "TR020001",
      p_current_prodcode: "P02001",
      p_prodcode: "PR0002",
      p_quantity: null,
    },
  }]);
});

test("Sales Detail delete route uses the delete-specific RPC and returns no data", async () => {
  assert.ok(detailRoute?.DELETE, "Sales Detail DELETE route is missing");
  const { calls } = makeContext(["delete_sale_detail"]);
  const response = await detailRoute.DELETE(request("DELETE"), detailContext);
  assert.equal(response.status, 204);
  assert.equal(await response.text(), "");
  assert.deepEqual(calls, [{
    name: "delete_sale_detail",
    params: { p_transno: "TR020001", p_prodcode: "P02001" },
  }]);
});

test("Sales Detail API maps duplicate Products to a conflict", async () => {
  assert.ok(detailsRoute?.POST, "Sales Detail POST route is missing");
  makeContext(["add_sale_detail"], { data: null, error: { code: "23505", message: "duplicate key" } });
  const response = await detailsRoute.POST(request("POST", { prodcode: "PR0001", quantity: "1" }), detailsContext);
  assert.equal(response.status, 409);
});

test("Sales Detail API maps invalid SQL parameters to a client error", async () => {
  assert.ok(detailsRoute?.POST, "Sales Detail POST route is missing");
  makeContext(["add_sale_detail"], { data: null, error: { code: "22023", message: "invalid parameter" } });
  const response = await detailsRoute.POST(request("POST", { prodcode: "PR0001", quantity: "1" }), detailsContext);
  assert.equal(response.status, 400);
});

test("Payment rights unlock only the granted payment features without revealing Sale Detail", async () => {
  assert.ok(detailsRoute?.GET && detailsRoute?.POST);
  for (const right of ["view_payment", "add_payment"]) {
    const { calls } = makeContext([right]);
    const response = await detailsRoute.GET(request("GET"), detailsContext);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      sale: null,
      lines: [],
      permissions: {
        view: false,
        add: false,
        edit: false,
        delete: false,
        viewAmounts: false,
        payments: { view: right === "view_payment", add: right === "add_payment" },
      },
    });
    const addLine = await detailsRoute.POST(request("POST", { prodcode: "P02001", quantity: 1 }), detailsContext);
    assert.equal(addLine.status, 403);
    assert.deepEqual(calls, []);
  }
});

test("inactive sale record history and restores require both the manager role and matching rights", async () => {
  const url = "http://localhost/api/sales/TR020001/history?kind=payments";
  const patch = () => new Request(url, { method: "PATCH", body: JSON.stringify({ code: "OR000001", deleted: false }) });
  const rights = ["view_payment", "delete_payment"];
  const { calls: userCalls } = makeContext(rights);
  assert.equal((await historyRoute.GET(new Request(url), detailsContext)).status, 403);
  assert.equal((await historyRoute.PATCH(patch(), detailsContext)).status, 403);
  assert.deepEqual(userCalls, []);

  const { calls: readOnlyCalls } = makeContext(["view_payment"], { data: [], error: null }, "admin");
  const list = await historyRoute.GET(new Request(url), detailsContext);
  assert.deepEqual(await list.json(), { records: [], canChange: false });
  assert.equal((await historyRoute.PATCH(patch(), detailsContext)).status, 403);
  assert.deepEqual(readOnlyCalls.map(({ name }) => name), ["sale_record_history"]);

  const { calls } = makeContext(rights, { data: null, error: { code: "P2011" } }, "superadmin");
  assert.equal((await historyRoute.PATCH(patch(), detailsContext)).status, 409);
  assert.deepEqual(calls, [{
    name: "set_sale_record_deleted",
    params: { p_transno: "TR020001", p_kind: "payments", p_code: "OR000001", p_deleted: false },
  }]);
});
