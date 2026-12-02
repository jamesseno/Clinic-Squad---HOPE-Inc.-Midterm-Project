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

const { mapBusinessDatabaseError } = await import(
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
