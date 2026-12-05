import assert from "node:assert/strict";
import test from "node:test";
import { validateSaleHeaderInput } from "../lib/sprint2-validation";

test("normalizes existing customer and employee codes for a valid sale date", () => {
  assert.deepEqual(validateSaleHeaderInput({
    salesdate: "2026-12-01",
    custno: "c0001",
    empno: "00005",
  }), {
    ok: true,
    value: { salesdate: "2026-12-01", custno: "C0001", empno: "00005" },
  });
});

test("rejects missing customer or employee identities", () => {
  const result = validateSaleHeaderInput({ salesdate: "2026-12-01", custno: "", empno: "" });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.fieldErrors.custno);
    assert.ok(result.fieldErrors.empno);
  }
});

test("rejects impossible dates and caller-supplied transaction numbers", () => {
  const invalidDate = validateSaleHeaderInput({
    salesdate: "2026-02-30",
    custno: "C0001",
    empno: "00005",
  });
  assert.equal(invalidDate.ok, false);
  if (!invalidDate.ok) assert.ok(invalidDate.fieldErrors.salesdate);

  const zeroYear = validateSaleHeaderInput({
    salesdate: "0000-01-01",
    custno: "C0001",
    empno: "00005",
  });
  assert.equal(zeroYear.ok, false);
  if (!zeroYear.ok) assert.ok(zeroYear.fieldErrors.salesdate);

  const suppliedNumber = validateSaleHeaderInput({
    salesdate: "2026-12-01",
    custno: "C0001",
    empno: "00005",
    transno: "TR000999",
  });
  assert.equal(suppliedNumber.ok, false);
  if (!suppliedNumber.ok) assert.ok(suppliedNumber.fieldErrors.transno);
});
