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

const { POST } = await import(new URL("../app/api/payments/route.ts", import.meta.url).href) as {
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

const validPayment = {
  orno: "OR000001",
  paydate: "2026-12-03",
  amount: "25.4",
  transno: "TR000001",
};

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
