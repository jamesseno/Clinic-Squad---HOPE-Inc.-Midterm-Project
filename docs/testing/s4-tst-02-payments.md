# S4-TST-02 — Payment and Balance Test Plan

**Issue:** [#62](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/62)

**Status:** The SQL regression passed 12/12 on a disposable PostgreSQL 17.11 Unix-socket database. Payment API, authorization, and browser tests remain pending issue #57.

## Contract and policy boundary

The Student Guide §§2.3 and 4.2 describe a Payment as an official receipt number, date, amount, and linked sale; the displayed balance is `sale total - active payments`. PR #249's `sales_balance_active` view sums active receipts, returns zero paid when none exist, propagates a NULL receipt amount, and leaves overpaid balances negative.

The Guide does not define whether a Payment endpoint must refuse an amount above the current balance. Issue #47 also leaves posting limits pending an owner/API decision. Therefore tests below verify the derived balance for overpaid legacy/seeded data; they do not specify whether the future Payment API accepts or rejects an overpayment.

## Database regression cases

| ID | Case | Expected result |
|---|---|---|
| PAY-P-01 | Multiple partial receipts | Active receipt amounts sum; sale balance is sale total minus that sum. |
| PAY-P-02 | Soft-deleted receipt | Deleted receipt is excluded from paid total; balance increases accordingly. |
| PAY-P-03 | Fully paid transaction | Balance is 0.00. |
| PAY-P-04 | Active receipts exceed the sale total | The balance view returns the negative difference; this is a view-calculation assertion, not an API posting rule. |
| PAY-P-05 | Payment has a NULL amount | Paid total and balance are NULL rather than silently partial. |
| PAY-P-06 | Sale total is incomplete from a missing eligible price | Balance remains NULL. |
| PAY-P-07 | Empty active sale and customer with no sales | Sale and customer balances are 0.00. |
| PAY-P-08 | Customer has multiple active sales | Customer balance sums all active sale balances, including a negative balance. |
| PAY-N-01 | Payment references an unknown sale | Database foreign key rejects the row. |
| PAY-N-02 | Duplicate official receipt number | Primary key rejects the duplicate. |
| PAY-N-03 | API roles attempt to read balance views directly | `anon`, `authenticated`, and `service_role` have no direct SELECT grant pending the payment/balance authorization boundary. |

## Deferred application cases

Once issue #57 has a Payment API/UI, execute positive and invalid amount/date requests, duplicate receipt responses, right-specific view/add/edit/delete access, multiple transaction flows, and role-dependent history. Do not infer API overpayment behavior from the balance view. No authenticated browser or hosted database result is claimed here.
