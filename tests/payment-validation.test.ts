import assert from "node:assert/strict";
import test from "node:test";

const { validatePaymentInput } = await import(
  new URL("../lib/sprint2-validation.ts", import.meta.url).href
);

test("payment input trims and normalizes the official receipt and amount", () => {
  assert.deepEqual(
    validatePaymentInput({
      orno: " or123456 ",
      paydate: "2024-02-29",
      amount: "12.3",
      transno: " tr000001 ",
    }),
    {
      ok: true,
      value: {
        orno: "OR123456",
        paydate: "2024-02-29",
        amount: "12.30",
        transno: "TR000001",
      },
    },
  );
});

test("payment input rejects malformed, incomplete, or unexpected fields", () => {
  for (const payload of [
    null,
    [],
    { orno: "OR123456", paydate: "2024-01-01", amount: "1.00", transno: "TR000001", balance: "0" },
    { orno: "OR123456", paydate: "2024-01-01", amount: "1.00" },
    { orno: "OR123456", paydate: "2024-02-30", amount: "1.00", transno: "TR000001" },
    { orno: "RCPT0001", paydate: "2024-01-01", amount: "1.00", transno: "TR000001" },
    { orno: "OR123456", paydate: "2024-01-01", amount: "1.00", transno: "T000001" },
  ]) {
    assert.equal(validatePaymentInput(payload).ok, false, JSON.stringify(payload));
  }
});

test("payment input accepts positive exact-cent values within the database range", () => {
  for (const amount of ["0.01", "1", "1.2", "99999999.99"]) {
    const result = validatePaymentInput({
      orno: "OR000001",
      paydate: "2024-01-01",
      amount,
      transno: "TR000001",
    });
    assert.equal(result.ok, true, amount);
  }
});

test("payment input rejects zero, negative, over-precision, exponent, and out-of-range amounts", () => {
  for (const amount of ["0", "0.00", "-1.00", "1.001", "1e2", "100000000.00", 1]) {
    const result = validatePaymentInput({
      orno: "OR000001",
      paydate: "2024-01-01",
      amount,
      transno: "TR000001",
    });
    assert.equal(result.ok, false, String(amount));
  }
});
