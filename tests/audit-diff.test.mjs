import assert from "node:assert/strict";
import test from "node:test";
import { diffAuditValues } from "../lib/audit-diff.ts";

test("returns only changed fields with readable nested paths", () => {
  assert.deepEqual(
    diffAuditValues(
      { record: "A1", address: { city: "Old", postcode: "111" }, items: [{ quantity: 1 }], active: null },
      { record: "A1", address: { city: "New", postcode: "111" }, items: [{ quantity: 2 }], active: null, enabled: true },
    ),
    [
      { field: "address.city", before: '"Old"', after: '"New"' },
      { field: "enabled", before: "—", after: "true" },
      { field: "items[0].quantity", before: "1", after: "2" },
    ],
  );
});

test("distinguishes an explicit null value from a missing field", () => {
  assert.deepEqual(diffAuditValues({ note: null }, {}), [
    { field: "note", before: "null", after: "—" },
  ]);
});

test("treats a missing root snapshot as an absent side of the change", () => {
  assert.deepEqual(diffAuditValues(null, { name: "T-1" }), [
    { field: "name", before: "—", after: '"T-1"' },
  ]);
});

test("shows a string-to-null type change", () => {
  assert.deepEqual(diffAuditValues({ value: "null" }, { value: null }), [
    { field: "value", before: '"null"', after: "null" },
  ]);
});

test("returns no changes for matching snapshots", () => {
  assert.deepEqual(diffAuditValues({ id: "A1", amount: 0 }, { id: "A1", amount: 0 }), []);
});
