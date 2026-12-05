import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

interface RpcResult {
  data: unknown[] | null;
  error: { code?: string; message?: string } | null;
}

const apiMockUrl = `data:text/javascript,${encodeURIComponent(`
export async function getSprint2ApiContext() {
  return globalThis.__salesLifecycleContext;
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
const nextServerMockUrl = `data:text/javascript,${encodeURIComponent(
  "export const NextResponse = { json: (body, init) => Response.json(body, init) }",
)}`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/sprint2-api") return { url: apiMockUrl, shortCircuit: true };
    if (specifier === "next/server") return { url: nextServerMockUrl, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const { setSaleDeleted } = await import(
  new URL("../lib/sales-lifecycle-api.ts", import.meta.url).href
) as { setSaleDeleted(transno: string, isDeleted: boolean): Promise<Response> };

function makeContext(
  roleCode: "superadmin" | "admin" | "user",
  rights: string[],
  result: RpcResult = { data: [], error: null },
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
  return { context, calls };
}

function setApiContext(context: unknown) {
  (globalThis as typeof globalThis & { __salesLifecycleContext?: unknown }).__salesLifecycleContext = context;
}

test("requires an administrative role and delete_sale before calling the RPC", async () => {
  const user = makeContext("user", ["delete_sale"]);
  setApiContext(user.context);
  assert.equal((await setSaleDeleted("TR000001", true)).status, 403);
  assert.deepEqual(user.calls, []);

  const admin = makeContext("admin", []);
  setApiContext(admin.context);
  assert.equal((await setSaleDeleted("TR000001", true)).status, 403);
  assert.deepEqual(admin.calls, []);
});

test("validates the transaction number before calling the RPC", async () => {
  const { context, calls } = makeContext("admin", ["delete_sale"]);
  setApiContext(context);
  const response = await setSaleDeleted("TOO-LONG-123", true);
  assert.equal(response.status, 400);
  assert.deepEqual(calls, []);
});

test("routes soft-delete and restore through the guarded RPC", async () => {
  const { context, calls } = makeContext("admin", ["delete_sale"], {
    data: [{ transno: "TR000001", is_deleted: true, stamp: "DELETE Bea 2026-12-03 07:10 PM" }],
    error: null,
  });
  setApiContext(context);

  const deleted = await setSaleDeleted("tr000001", true);
  assert.equal(deleted.status, 200);
  assert.deepEqual(await deleted.json(), {
    sale: {
      transno: "TR000001",
      is_deleted: true,
      status: "Inactive",
      stamp: "DELETE Bea 2026-12-03 07:10 PM",
    },
  });

  const restored = await setSaleDeleted("TR000001", false);
  assert.equal(restored.status, 200);
  assert.deepEqual(calls, [
    { name: "set_sale_deleted", params: { p_transno: "TR000001", p_is_deleted: true } },
    { name: "set_sale_deleted", params: { p_transno: "TR000001", p_is_deleted: false } },
  ]);
});

test("maps active-child and inactive-parent failures to safe conflicts", async (t) => {
  for (const [code, deleted, expected] of [
    ["P0001", true, "Active Sale Detail or Payment rows prevent deletion."],
    ["23514", false, "Restore the Customer and Employee before restoring this Sale."],
    ["P0002", true, "The Sale is already in that state."],
  ] as const) {
    await t.test(code, async () => {
      const { context } = makeContext("admin", ["delete_sale"], {
        data: null,
        error: { code, message: "private database details" },
      });
      setApiContext(context);
      const response = await setSaleDeleted("TR000001", deleted);
      assert.equal(response.status, 409);
      assert.deepEqual(await response.json(), { error: expected });
    });
  }
});
