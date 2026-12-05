import assert from "node:assert/strict";
import test from "node:test";
import { formatSaleTotal } from "../lib/sales-display";

test("keeps an incomplete total distinct from a real zero", () => {
  assert.equal(formatSaleTotal(null), "Incomplete");
  assert.equal(formatSaleTotal(0), "$0.00");
  assert.equal(formatSaleTotal(47.02), "$47.02");
});
