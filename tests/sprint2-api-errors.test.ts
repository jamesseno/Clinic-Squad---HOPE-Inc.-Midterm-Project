import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const dependencyStub = `data:text/javascript,${encodeURIComponent(`
export function createAdminClient() {}
export function createClient() {}
export async function getBusinessAccess() {}
`)}`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (["@/lib/supabase/admin", "@/lib/supabase/server", "@/lib/business-access"].includes(specifier)) {
      return { url: dependencyStub, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { mapBusinessDatabaseError } = await import(new URL("../lib/sprint2-api.ts", import.meta.url).href) as {
  mapBusinessDatabaseError(error: { code?: string; message?: string }, operation: string): {
    status: number;
    error: string;
  };
};

test("missing PostgREST tables and functions are reported as a database readiness error", () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    for (const code of ["PGRST202", "PGRST205"]) {
      assert.deepEqual(
        mapBusinessDatabaseError({ code, message: "Required object is missing from the schema cache" }, "report query"),
        {
          status: 503,
          error: "The database is not ready. Apply the Supabase migrations or refresh the PostgREST schema cache, then try again.",
        },
      );
    }
  } finally {
    console.error = originalError;
  }
});
