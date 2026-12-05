import assert from "node:assert/strict";
import test from "node:test";
import { canReadAuditLog, mapAuditReadError } from "../lib/audit-access.ts";

test("only the Superadmin role can read audit history", () => {
  assert.equal(canReadAuditLog("superadmin"), true);
  assert.equal(canReadAuditLog("admin"), false);
  assert.equal(canReadAuditLog("user"), false);
  assert.equal(canReadAuditLog("pending"), false);
});

test("maps a database permission failure after the Superadmin check to a service error", () => {
  assert.deepEqual(mapAuditReadError({ code: "42501" }), {
    status: 503,
    error: "Audit history could not be loaded. Try again or contact an administrator.",
  });
});

test("leaves unrelated database errors to the standard mapper", () => {
  assert.equal(mapAuditReadError({ code: "PGRST205" }), null);
});
