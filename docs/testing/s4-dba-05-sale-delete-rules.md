# S4-DBA-05 — Sale/child soft-delete rules

**Issue:** [#59](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/59)

**Status:** Database guard behavior is in #244; this draft adds Sales-focused regression coverage and a Developer/Tester contract. Application/API authorization remains separate.

## Allowed and blocked operations

| Operation | Result | Database behavior |
|---|---|---|
| Soft-delete a Sale with no active details or payments | Allowed | Sale becomes inactive; its retained history remains linked. |
| Soft-delete with one or more active SaleDetail rows | Blocked | SQLSTATE `P0001`, `Cannot delete sales row: active related records still exist.` |
| Soft-delete with one or more active Payment rows | Blocked | Same `P0001` error; payments remain attached. |
| Soft-delete with active details and active payments | Blocked | Same `P0001` error; no partial Sale/child change. |
| Soft-delete when every child row is already inactive | Allowed | Inactive children remain retained and inactive. |
| Add or restore an active detail/payment under an inactive Sale | Blocked | SQLSTATE `23514`, `Cannot write active <table> row: it references a soft-deleted parent.` |
| Restore a Sale whose Customer or Employee is inactive | Blocked | SQLSTATE `23514`; restore the parent first. |
| Restore children after the Sale and their other parents are active | Allowed | Each child is restored individually; previously inactive children are not auto-restored. |

Parent soft-delete runs at `READ COMMITTED`; DB06 rejects parent deletion at stronger isolation with SQLSTATE `0A000`. Detail and Payment rows are checked across row-security boundaries by the privileged child guard. Use the exact SQLSTATE/message in Developer and Tester error handling; do not hard-delete historical rows.

## Scope and dependencies

PR #244 / issue #68 supplies the hardened child guard and race protection. This test-only PR reuses that implementation; it adds no migration or authorization surface. Sales and Payment API/role checks belong to the related Developer work (#54/#57/#64) and must not rely on hidden UI controls.

## Validation boundary

The rollback-only SQL suite is intended for a dedicated local PostgreSQL 17.11 Unix-socket database. It checks child-presence combinations, failure atomicity, and parent/child restoration order. It does not claim hosted, PostgREST, browser, or concurrent-race coverage; those remain in their respective PRs and release checks.
