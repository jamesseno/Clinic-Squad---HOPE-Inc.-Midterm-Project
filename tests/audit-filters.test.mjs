import assert from "node:assert/strict";
import test from "node:test";
import { escapeAuditActorPattern, parseAuditFilters } from "../lib/audit-filters.ts";

function parse(entries) {
  return parseAuditFilters(new URLSearchParams(entries));
}

test("defaults to page one with no filters", () => {
  assert.deepEqual(parse([]), {
    ok: true,
    filters: { from: null, to: null, action: null, table: null, actor: null, page: 1 },
  });
});

test("trims text filters and normalizes the action", () => {
  assert.deepEqual(
    parse([
      ["from", "2024-02-29"],
      ["to", "2024-03-01"],
      ["action", " edit "],
      ["table", " CUSTOMER "],
      ["actor", " alex@example.com "],
      ["page", "2"],
    ]),
    {
      ok: true,
      filters: {
        from: "2024-02-29",
        to: "2024-03-01",
        action: "EDIT",
        table: "customer",
        actor: "alex@example.com",
        page: 2,
      },
    },
  );
});

test("accepts a leap-day date", () => {
  const result = parse([["from", "2024-02-29"]]);
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.filters.from, "2024-02-29");
});

test("rejects an impossible calendar date", () => {
  assert.equal(parse([["from", "2025-02-29"]]).ok, false);
});

test("rejects a date range that ends before it starts", () => {
  assert.equal(parse([["from", "2025-04-02"], ["to", "2025-04-01"]]).ok, false);
});

test("rejects an unknown action", () => {
  assert.equal(parse([["action", "INSERT"]]).ok, false);
});

test("rejects table filters longer than the audit table name column", () => {
  assert.equal(parse([["table", "x".repeat(31)]]).ok, false);
});

test("rejects actor filters longer than the audit actor column", () => {
  assert.equal(parse([["actor", "x".repeat(51)]]).ok, false);
});

test("rejects non-integer page values", () => {
  assert.equal(parse([["page", "1.5"]]).ok, false);
});

test("rejects page zero", () => {
  assert.equal(parse([["page", "0"]]).ok, false);
});

test("rejects pages above the supported limit", () => {
  assert.equal(parse([["page", "1001"]]).ok, false);
});

test("treats SQL LIKE wildcard characters in actor searches as literal text", () => {
  assert.equal(escapeAuditActorPattern("a_b%c\\d"), "a\\_b\\%c\\\\d");
});
