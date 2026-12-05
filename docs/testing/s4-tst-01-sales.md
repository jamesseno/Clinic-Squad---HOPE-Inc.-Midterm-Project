# S4-TST-01 — Sales Transaction and Price-as-of-Date

**Issue:** [#55](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/55)

**Status:** Scenario plan aligned to the owner-approved amount contract. Line-item execution remains pending issue #54; this document is not a test result.

## Contract and evidence

The owner-provided Student Guide, §2.5, shows a sale total derived from active detail lines and the price effective on the sale date. Issue #45 records the owner-confirmed calculation contract (2026-12-02): newest active price on or before Sales Date; no eligible price or NULL quantity produces an incomplete NULL line; any incomplete active line makes the transaction total NULL; deleted lines do not contribute; priced zero quantity yields zero; and an empty active transaction totals 0.00 as a documented inference.

## Scenarios

| ID | Scenario | Expected result |
|---|---|---|
| SAL-P-01 | Price effective exactly on Sales Date | Use that active price. |
| SAL-P-02 | Multiple price-history rows, including a future row | Use the latest active price at or before Sales Date; ignore future and deleted prices. |
| SAL-P-03 | Multiple complete sale lines | Reconcile each `quantity × eligible price` and the transaction sum. Student Guide example T-001: `10 × 13.75 + 2 × 48.50 = 234.50`. |
| SAL-P-04 | Active line with no eligible price | Unit price and line amount are NULL; the active transaction total is NULL, with no partial sum or zero substitution. |
| SAL-P-05 | Active line with NULL quantity | Line amount and transaction total are NULL. |
| SAL-P-06 | Zero quantity with an eligible price | Line amount is 0.00; zero quantity is accepted. If all valid lines total zero, transaction total is 0.00. |
| SAL-P-07 | Soft-deleted detail line beside complete active lines | Exclude the deleted line from the transaction total. |
| SAL-P-08 | Empty active transaction | Total is 0.00 (the issue #45 documented inference). |
| SAL-N-01 | Missing/deleted Customer or invalid Employee foreign key | Reject the invalid relationship; no orphan header is created. |
| SAL-N-02 | Caller lacks the required header or line action right | Deny the corresponding operation through its server-side authorization boundary. |
| SAL-N-03 | API caller attempts direct Sales/SalesDetail writes | Deny direct table writes; use the authorized RPC path. |

The approved contract does not specify negative-quantity or maximum-quantity limits. Do not assume values for those cases; verify any application validation against the schema and issue #54 contract before adding assertions.

## Out of scope for this test plan

Transaction-number uniqueness is covered by issue #48. Receipt identity, payment posting, and overpayment policy belong to issues #57/#62; the latter remains unsettled by the Student Guide. Delete/restore behavior with active details or payments belongs to #59/#64. These must not be treated as tested by this plan.

## Execution boundary

PR #248 provides calculation views, and PR #251 provides Sales header/list flows, but line-item CRUD/API implementation for #54 is not present in `main`. Execute the line-level scenarios on the integrated #54/#248 migration chain when it exists. No hosted database or browser behavior is claimed here.
