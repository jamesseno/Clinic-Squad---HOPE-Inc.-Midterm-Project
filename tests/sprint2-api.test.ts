import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const dependencyStub = `data:text/javascript,${encodeURIComponent(`
export async function createAdminClient() { return null; }
export async function createClient() { return null; }
export async function getBusinessAccess() { return null; }
`)}`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier === "@/lib/supabase/admin" ||
      specifier === "@/lib/supabase/server" ||
      specifier === "@/lib/business-access"
    ) {
      return { url: dependencyStub, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { canReadPrices, canReadProducts, mapBusinessDatabaseError } = await import(
  new URL("../lib/sprint2-api.ts", import.meta.url).href
);

test("treats a missing RPC in the PostgREST schema cache as database not ready", () => {
  assert.deepEqual(
    mapBusinessDatabaseError({ code: "PGRST202" }, "sale creation"),
    {
      status: 503,
      error: "The database is not ready. Apply the Supabase migrations, then try again.",
    },
  );
});

test("managers can read Products and Prices without needing a write right", () => {
  for (const roleCode of ["admin", "superadmin"] as const) {
    const access = { roleCode, userId: "manager", email: "manager@example.test", rights: new Set<never>() };
    assert.equal(canReadProducts(access), true);
    assert.equal(canReadPrices(access), true);
  }
});

test("a User needs a product or price right to read Products and a price right to read prices", () => {
  const user = { roleCode: "user" as const, userId: "user", email: "user@example.test" };
  assert.equal(canReadProducts({ ...user, rights: new Set() }), false);
  assert.equal(canReadPrices({ ...user, rights: new Set(["edit_product"]) }), false);
  const priceAccess = { ...user, rights: new Set(["delete_price"] as const) };
  assert.equal(canReadProducts(priceAccess), true);
  assert.equal(canReadPrices(priceAccess), true);
});
