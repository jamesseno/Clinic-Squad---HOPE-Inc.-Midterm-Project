import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBusinessAccess } from "../lib/business-access";

function queryResult(data: unknown) {
  const result = { data, error: null };
  const builder = {
    select: () => builder,
    eq: () => builder,
    in: () => builder,
    maybeSingle: async () => result,
    then: (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return builder;
}

test("keeps seeded Sales rights and filters out unseeded aliases", async () => {
  const rightCodes = [
    "add_sale",
    "edit_sale",
    "delete_sale",
    "view_sale_detail",
    "add_sale_detail",
    "edit_sale_detail",
    "delete_sale_detail",
    "view_sale",
    "view_payment",
  ];
  const session = {
    auth: {
      getUser: async () => ({
        data: { user: { id: "user-1", email: "sales@example.test" } },
        error: null,
      }),
    },
  };
  const admin = {
    from(table: string) {
      if (table === "app_user") {
        return queryResult({
          id: "user-1",
          email: "sales@example.test",
          role_id: 1,
          account_status: "active",
          is_blocked: false,
        });
      }
      if (table === "app_role") return queryResult({ role_code: "user" });
      if (table === "role_permission") return queryResult(rightCodes.map((_, right_id) => ({ right_id })));
      if (table === "user_permission") return queryResult([]);
      if (table === "rights_catalog") return queryResult(rightCodes.map((right_code) => ({ right_code })));
      throw new Error(`Unexpected table: ${table}`);
    },
  };

  const result = await getBusinessAccess(
    session as unknown as SupabaseClient,
    admin as unknown as SupabaseClient,
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(
    [...result.access.rights].sort(),
    [
      "add_sale",
      "add_sale_detail",
      "delete_sale",
      "delete_sale_detail",
      "edit_sale",
      "edit_sale_detail",
      "view_payment",
      "view_sale_detail",
    ],
  );
});
