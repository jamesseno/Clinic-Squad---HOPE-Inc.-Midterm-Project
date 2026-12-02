import assert from "node:assert/strict";
import test from "node:test";
const validation = await import(new URL("../lib/sprint2-validation.ts", import.meta.url).href) as {
  validateSaleDetailInput?: SaleDetailValidator;
};

type SaleDetailValidator = (input: unknown) => {
  ok: true;
  value: { prodcode: string; quantity: string | null };
} | { ok: false; error: string; fieldErrors: Record<string, string> };

function validate(input: unknown) {
  const validator = validation.validateSaleDetailInput;
  assert.equal(typeof validator, "function", "sale detail input validation is missing");
  return validator!(input);
}

test("sale detail validation normalizes Product codes and preserves NULL quantity", () => {
  assert.deepEqual(validate({ prodcode: " pr0003 ", quantity: null }), {
    ok: true,
    value: { prodcode: "PR0003", quantity: null },
  });
});

test("sale detail validation accepts zero and two-decimal quantities", () => {
  assert.deepEqual(validate({ prodcode: "PR0003", quantity: "0.00" }), {
    ok: true,
    value: { prodcode: "PR0003", quantity: "0.00" },
  });
  assert.deepEqual(validate({ prodcode: "PR0003", quantity: "12.5" }), {
    ok: true,
    value: { prodcode: "PR0003", quantity: "12.5" },
  });
  assert.deepEqual(validate({ prodcode: "PR0003", quantity: ".5" }), {
    ok: true,
    value: { prodcode: "PR0003", quantity: "0.5" },
  });
  assert.deepEqual(validate({ prodcode: "PR0003", quantity: "0001.50" }), {
    ok: true,
    value: { prodcode: "PR0003", quantity: "0001.50" },
  });
});

test("sale detail validation rejects negative, over-precision, and out-of-range quantities", () => {
  for (const quantity of ["-1", "1.234", "100000000"]) {
    const result = validate({ prodcode: "PR0003", quantity });
    assert.equal(result.ok, false, `expected ${quantity} to be rejected`);
    if (!result.ok) assert.ok(result.fieldErrors.quantity);
  }
});

test("sale detail validation rejects malformed payloads", () => {
  for (const payload of [
    { prodcode: "", quantity: "1" },
    { prodcode: "TOOLONG7", quantity: "1" },
    { prodcode: "PR0003", quantity: "" },
    { prodcode: "PR0003" },
    { prodcode: "PR0003", quantity: "1", extra: true },
  ]) {
    assert.equal(validate(payload).ok, false);
  }
});
