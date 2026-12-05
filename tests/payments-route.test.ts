import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

interface RpcResult {
  data: unknown[] | null;
  error: { code?: string; message?: string } | null;
}

const apiMockUrl = `data:text/javascript,${encodeURIComponent(`
export async function getSprint2ApiContext() {
  return globalThis.__paymentApiContext;
}
export function hasRight(context, right) {
  return context.access.rights.has(right);
}
export function mapBusinessDatabaseError(error) {
  return error.code === "42501"
    ? { status: 403, error: "You do not have permission to perform this action." }
    : { status: 500, error: "The record could not be saved." };
}
`)}`;
const validationModuleUrl = new URL("../lib/sprint2-validation.ts", import.meta.url).href;
const nextServerMockUrl = `data:text/javascript,${encodeURIComponent(
  "export const NextResponse = { json: (body, init) => Response.json(body, init) }",
)}`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/sprint2-api") return { url: apiMockUrl, shortCircuit: true };
    if (specifier === "@/lib/sprint2-validation") return { url: validationModuleUrl, shortCircuit: true };
    if (specifier === "next/server") return { url: nextServerMockUrl, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const { GET, POST } = await import(new URL("../app/api/payments/route.ts", import.meta.url).href) as {
  GET(request: Request): Promise<Response>;
  POST(request: Request): Promise<Response>;
};

function makeContext(rights: string[], result: RpcResult = { data: [], error: null }) {
  const calls: Array<{ name: string; params: unknown }> = [];
  const context = {
    ok: true,
    access: { rights: new Set(rights) },
    session: {
      rpc: async (name: string, params: unknown) => {
        calls.push({ name, params });
        return result;
      },
    },
  };
  return { context, calls };
}

function setApiContext(context: unknown) {
  (globalThis as typeof globalThis & { __paymentApiContext?: unknown }).__paymentApiContext = context;
}

function request(payload: unknown) {
  return new Request("http://localhost/api/payments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

function getRequest(query: string) {
  return new Request(`http://localhost/api/payments${query}`);
}

const validPayment = {
  orno: "OR000001",
  paydate: "2026-12-03",
  amount: "25.4",
  transno: "TR000001",
};

test("GET requires view_payment and makes no database call when denied", async () => {
  const { context, calls } = makeContext(["add_payment"]);
  setApiContext(context);

  const response = await GET(getRequest("?transno=TR000001"));
  assert.equal(response.status, 403);
  assert.deepEqual(calls, []);
});

test("GET reads a sale balance without exposing the transaction total", async () => {
  const { context, calls } = makeContext(["view_payment"], {
    data: [{
      transno: "TR000001",
      payments_total: "25.00",
      balance: "75.00",
      payments: [{ orno: "OR000001", paydate: "2026-05-02", amount: "25.00" }],
    }],
    error: null,
  });
  setApiContext(context);

  const response = await GET(getRequest("?transno=tr000001"));
  const body = await response.json() as { saleBalance: Record<string, unknown> };
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(calls, [{ name: "payment_balance_for_sale", params: { p_transno: "TR000001" } }]);
  assert.deepEqual(body.saleBalance, {
    transno: "TR000001",
    payments_total: "25.00",
    balance: "75.00",
    payments: [{ orno: "OR000001", paydate: "2026-05-02", amount: "25.00" }],
  });
  assert.equal("transaction_total" in body.saleBalance, false);
});

test("GET preserves incomplete sale totals as null instead of showing partial payment data", async () => {
  const { context } = makeContext(["view_payment"], {
    data: [{
      transno: "TR000002",
      payments_total: null,
      balance: null,
      payments: [{ orno: "OR000002", paydate: "2026-05-02", amount: "2.00" }],
    }],
    error: null,
  });
  setApiContext(context);

  const response = await GET(getRequest("?transno=TR000002"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    saleBalance: {
      transno: "TR000002",
      payments_total: null,
      balance: null,
      payments: [{ orno: "OR000002", paydate: "2026-05-02", amount: "2.00" }],
    },
  });
});

test("GET reads a customer aggregate through the authorized RPC", async () => {
  const { context, calls } = makeContext(["view_payment"], {
    data: [{ custno: "C0001", customer_balance: null }],
    error: null,
  });
  setApiContext(context);

  const response = await GET(getRequest("?custno=c0001"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    customerBalance: { custno: "C0001", customer_balance: null },
  });
  assert.deepEqual(calls, [{ name: "payment_balance_for_customer", params: { p_custno: "C0001" } }]);
});

test("GET rejects missing, ambiguous, repeated, and malformed balance keys", async () => {
  const { context, calls } = makeContext(["view_payment"]);
  setApiContext(context);

  for (const query of [
    "",
    "?transno=TR000001&custno=C0001",
    "?transno=TR000001&transno=TR000002",
    "?transno=bad",
    "?custno=TOOLONG",
    "?unknown=value",
  ]) {
    const response = await GET(getRequest(query));
    assert.equal(response.status, 400, query);
  }
  assert.deepEqual(calls, []);
});

test("GET maps an inactive or missing balance row to 404", async () => {
  const { context } = makeContext(["view_payment"], {
    data: null,
    error: { code: "23503", message: "private database detail" },
  });
  setApiContext(context);

  const response = await GET(getRequest("?custno=C0001"));
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {
    error: "The selected customer does not exist or is inactive.",
  });
});

test("POST requires add_payment before calling the database", async () => {
  const { context, calls } = makeContext(["view_payment"]);
  setApiContext(context);

  const response = await POST(request(validPayment));
  assert.equal(response.status, 403);
  assert.deepEqual(calls, []);
});

test("POST returns only a generic acknowledgment without view_payment", async () => {
  const { context, calls } = makeContext(["add_payment"], {
    data: [{ orno: "OR000001", paydate: "2026-12-03", amount: "25.40", transno: "TR000001" }],
    error: null,
  });
  setApiContext(context);

  const response = await POST(request(validPayment));
  const body = await response.json();
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(calls, [{
    name: "create_payment",
    params: {
      p_orno: "OR000001",
      p_paydate: "2026-12-03",
      p_amount: "25.40",
      p_transno: "TR000001",
    },
  }]);
  assert.deepEqual(body, { recorded: true });
});

test("POST returns the refreshed paid total and balance only to payment viewers", async () => {
  const { context } = makeContext(["add_payment", "view_payment"], {
    data: [{
      orno: "OR000001",
      paydate: "2026-12-03",
      amount: "25.40",
      transno: "TR000001",
      payments_total: "25.40",
      balance: "74.60",
    }],
    error: null,
  });
  setApiContext(context);

  const response = await POST(request(validPayment));
  const body = await response.json() as { payment: Record<string, unknown> };
  assert.equal(response.status, 201);
  assert.equal(body.payment.orno, "OR000001");
  assert.equal(body.payment.amount, "25.40");
  assert.equal(body.payment.transno, "TR000001");
  assert.equal(body.payment.payments_total, "25.40");
  assert.equal(body.payment.balance, "74.60");
  assert.equal("transaction_total" in body.payment, false);
});

test("POST validates the receipt before calling the database", async () => {
  const { context, calls } = makeContext(["add_payment"]);
  setApiContext(context);

  const response = await POST(request({ ...validPayment, amount: "1.001" }));
  assert.equal(response.status, 400);
  assert.deepEqual(calls, []);
});

test("POST maps duplicate, over-balance, and inactive-sale errors safely", async (t) => {
  for (const [code, status, expected] of [
    ["23505", 409, "An official receipt with that number already exists."],
    ["23514", 409, "Payment exceeds the current sale balance."],
    ["23503", 404, "The selected sale is not active or does not exist."],
  ] as const) {
    await t.test(code, async () => {
      const { context } = makeContext(["add_payment"], {
        data: null,
        error: { code, message: "private database details" },
      });
      setApiContext(context);
      const response = await POST(request(validPayment));
      assert.equal(response.status, status);
      assert.deepEqual(await response.json(), { error: expected });
    });
  }
});
