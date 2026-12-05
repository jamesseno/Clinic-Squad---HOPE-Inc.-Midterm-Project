# S4-TST-02 — Payment and Balance Test Plan

**Issue:** [#62](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/62)

**Status:** The SQL regression passed 12/12 on a disposable PostgreSQL 17.11 Unix-socket database. The Payment API overpayment behavior is implemented and tested in PR #260; API integration and browser verification remain pending.

## Contract and policy boundary

The Student Guide §§2.3 and 4.2 describe a Payment as an official receipt number, date, amount, and linked sale; the displayed balance is `sale total - active payments`. PR #249's `sales_balance_active` view sums active receipts, returns zero paid when none exist, propagates a NULL receipt amount, and leaves existing overpaid balances negative.

On 2026-12-04, the owner confirmed that the Payment API must reject a new receipt above the sale's current balance and reject further receipts against an already overpaid sale. Existing negative balances remain unchanged. PR #260 implements this write rule and records its API/SQL checks; this PR tests the derived balance views, including historical negative balances.

## Database regression cases

| ID | Case | Expected result |
|---|---|---|
| PAY-P-01 | Multiple partial receipts | Active receipt amounts sum; sale balance is sale total minus that sum. |
| PAY-P-02 | Soft-deleted receipt | Deleted receipt is excluded from paid total; balance increases accordingly. |
| PAY-P-03 | Fully paid transaction | Balance is 0.00. |
| PAY-P-04 | Existing active receipts exceed the sale total | The balance view returns the negative difference; the API rejects any additional receipt. |
| PAY-P-05 | Payment has a NULL amount | Paid total and balance are NULL rather than silently partial. |
| PAY-P-06 | Sale total is incomplete from a missing eligible price | Balance remains NULL. |
| PAY-P-07 | Empty active sale and customer with no sales | Sale and customer balances are 0.00. |
| PAY-P-08 | Customer has multiple active sales | Customer balance sums all active sale balances, including a negative balance. |
| PAY-N-01 | Payment references an unknown sale | Database foreign key rejects the row. |
| PAY-N-02 | Duplicate official receipt number | Primary key rejects the duplicate. |
| PAY-N-03 | API roles attempt to read balance views directly | `anon`, `authenticated`, and `service_role` have no direct SELECT grant pending the payment/balance authorization boundary. |

## Deferred application cases

PR #260 covers positive and over-balance API requests, duplicate receipt responses, and `view_payment` authorization. The remaining application/browser integration and role-dependent history checks have not been run. No authenticated browser or hosted database result is claimed here.
