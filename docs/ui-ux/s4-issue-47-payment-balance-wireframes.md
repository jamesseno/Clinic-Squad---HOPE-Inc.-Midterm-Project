# S4-UIX-02 — Payment and balance PNG wireframes

**Issue:** [#47 — Payment and balance screens](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/47)

**Fidelity:** Static PNG design screens exported at 2× plus the SVG vector mockup. No Figma file, app implementation, live balance check, or access-control behavior is claimed.

## SVG and PNG wireframes

- [Payment and balance overview (SVG)](./s4-issue-47-payment-balance-mockup.svg)
- [Payment entry — active sale](./s4-issue-47-payment-entry.png)
- [Payment and balance states](./s4-issue-47-payment-states.png)

![Payment entry against an active sale](./s4-issue-47-payment-entry.png)

![Payment and balance permission and data states](./s4-issue-47-payment-states.png)

## Source and integration status

- The assigned worktree is based on main at 79d4729b0f242b0b21d9fe3610a55c8eb4a956fb.
- PR #209 is open and unmerged against `sprint34/merge-pr`. Its SVG and PNGs are design sources, not evidence of a shipped screen.
- This handoff describes a proposed payment panel in the saved sale context. No payment API, database view, RLS policy, hosted balance, or permission path was exercised.
- All names, receipt identifiers, dates, amounts, and currency marks in the PNGs are illustrative. Confirm currency and display precision with the application/API owner.

## Payment entry contract

- Keep Sale, Customer, Employee, status, and the generated Transaction No. visible. The transaction number is read-only.
- Require OR No., Payment Date, and Amount. Provide Cancel and Record payment actions; preserve entered values after recoverable errors.
- The example uses a complete sale: sale total $1,250.00 minus $500.00 paid equals $750.00 remaining. A $200.00 draft payment previews $550.00 remaining after save. The balance changes only after a successful save.
- Accept only a positive amount within the current remaining balance, subject to final API/data-owner confirmation. A duplicate OR No., invalid date, stale balance, over-balance amount, permission denial, or network error needs clear feedback.
- For a complete positive-total sale with Paid equal to Sale Total, show Remaining $0.00 and Paid in full; disable or omit payment entry with an explanation. The state PNG shows Record payment disabled.
- A complete valid zero-total sale shows Sale total $0.00, Paid $0.00, and Remaining $0.00 as No payment due. Do not label it Paid in full or NULL/incomplete.

## Incomplete sale total

The approved S4-UIX-01 / issue #45 contract says any active sale line without an eligible sale-date price or with NULL quantity makes the transaction aggregate NULL/incomplete. Do not show a partial sum as the sale total, paid/remaining calculation, or balance. The incomplete-state PNG shows no numeric aggregate and marks balance-dependent payment entry unavailable. Confirm the posting rule against the API before implementation.

## Permission and lifecycle states

- A viewer with payment-view access but no add right sees permitted balance/history without the entry form or Record payment action.
- Without payment-view access, show no totals, remaining amount, OR numbers, payment rows, or hidden financial values.
- On an inactive/deleted sale, do not offer Record payment. Keep details/history read-only only where the viewer has the relevant view access.
- View, add, and edit/delete capabilities remain distinct server-issued rights. Pending DBA PR #249 defines `view_payment`, `add_payment`, `edit_payment`, and `delete_payment` in the Sales module; the UI must consume effective server grants and must not infer access from a role label. Sale restore remains governed by the separate Sales lifecycle task. This design does not grant rights.

## Empty, loading, error, and success behavior

- Announce balance and payment-history loading separately; retry only the failed portion.
- For no payments, retain an authorized balance summary and show No payments recorded.
- If balance data is unavailable, do not substitute zero. Keep payment entry unavailable until the service provides a valid balance.
- Keep safe user-entered values on validation, duplicate receipt, stale-balance, and network errors. Announce a successful save and refreshed balance without re-announcing the full page.

## Accessibility and responsive behavior

- The PNG field boxes are 56px high; action targets are at least 48px high. The Amount field illustrates a visible 3px purple focus ring.
- Keep persistent labels, required markers, keyboard order, visible focus, text status labels, and field-level errors in the implemented form. The screenshots are static and do not demonstrate keyboard behavior.
- On narrow screens, stack sale context and balance values, place payment fields in a single column, and keep Cancel/Record reachable without body-level horizontal scrolling.

## Developer handoff

Related implementation issues: [#57 — Record payment against a transaction](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/57), [#61 — Balance view per transaction and customer](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/61), and [#64 — Sale soft delete/restore/status/stamp](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/64).

Confirm currency, amount/date/receipt validation, payment-view and action-right names, incomplete-balance posting behavior, and server/RLS enforcement before implementation.
