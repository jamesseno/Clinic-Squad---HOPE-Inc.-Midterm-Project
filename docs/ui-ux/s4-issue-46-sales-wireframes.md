# S4-UIX-01 — Sales list, header, and line-item wireframe handoff

**Issue:** [#46](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/46)

**Fidelity:** PNG wireframes rendered at 2× plus the SVG vector mockup; static design proposal, not an implementation claim. No Figma file is included.

## SVG and PNG wireframes (2×)

- [Sales wireframe overview (SVG)](./s4-issue-46-sales-wireframe-mockup.svg)
- [Sales list — Admin](./s4-issue-46-sales-list-admin.png)
- [Sales list — Standard User](./s4-issue-46-sales-list-user.png)
- [New Sale header](./s4-issue-46-new-sale-header.png)
- [Sale Detail](./s4-issue-46-sale-detail.png)

The New Sale header and Sale Detail are separate screens.

## Current UI versus proposed design

**Clean main:** The assigned checkout is based on main SHA 79d4729b0f242b0b21d9fe3610a55c8eb4a956fb and contains no app/sales or app/api/sales routes. The Sales pages are not implemented in this checkout.

**PR #192:** GitHub reports the Sales implementation PR closed and unmerged, with head s4/issue-48-sales-list. Its metadata lists base main, although the task context called it a staging PR. Either way, its code is outside this clean checkout and is not shipped.

**Proposed design:** The New Sale screen shows a generated, read-only Transaction No. and saves only the header. Sale Detail is a separate step. The generated-number behavior remains an API/service contract to confirm before implementation; these PNGs do not claim it exists in main.

## Wireframes and flow

```text
Sales  [Search transaction/customer…] [Status: Active ▾] [+ New sale]
Transaction | Date | Customer | Employee | Total* | Status | Actions
(*balance fields only with payment-view right)

New sale
Transaction No.  [Generated on save / read-only preview]
Sales date*      [date]
Customer*        [Select existing customer ▾]
Employee*        [Select existing employee ▾]
[Cancel] [Create sale]

Sale detail: [Transaction No.] · [Date] · [Customer] · [Employee] · Status
Line items                         [Product ▾] [Qty*] [Add item]
Product | Unit price at sale | Quantity | Line total | Actions
                                      Transaction total: Incomplete until every active line is complete
```

Flow: New Sale → choose date/customer/employee → create header → detail view → add one or more Product/Quantity lines. Product choice resolves the existing product and price; show price as a read-only “Unit price at sale” snapshot and calculate each line total. In the Sale Detail example, $48 is the valid first line total only; the transaction total remains “Incomplete” while line 2 has no eligible price. Do not display that line value as a partial subtotal. The matching S-000124 row and summary values in both list wireframes also show “Incomplete.” Header and detail are separate persisted steps in current UI; make that boundary explicit (“Sale created; add items next”) so an empty header is not mistaken for a complete transaction.

## Roles, rights, and inactive data

- Sales list/detail and each create/read/edit/delete/restore action requires its own Sale/Sale Detail right. Hide unavailable actions; never rely on visual hiding for access control.
- Admin may see Status/Stamp and Active/Inactive/All filters only with the corresponding rights. Standard User receives active records and no administrative metadata.
- Customer and Employee dropdowns should include only selectable active records in permitted scope. If an existing linked record becomes inactive, retain the readable link on an old sale but prevent selecting it for a new sale; label it “Inactive—existing transaction” where needed.
- Product options require an active, priced product. If no eligible records exist, show a non-selectable explanation and disable submission rather than offering an empty select.
- **Transaction aggregate:** any active line with no eligible sale-date price or NULL quantity makes the transaction total NULL/incomplete. Show no numeric subtotal or transaction total until all active lines are complete; valid per-line totals may remain visible. Exclude deleted lines. Quantity zero with an eligible price is valid and yields a zero line total. An empty active sale totals $0.00 by owner-approved inference.
- **List summaries:** when any included transaction total is incomplete, the Admin gross-sales and Standard User visible-sales summaries show “Incomplete” instead of a partial cross-sale sum. This is a conservative wireframe inference to avoid implying the summary includes every listed transaction.
- **Student Guide §3.6:** the supplied guide describes sales as a header plus detail lines, says list totals are calculated from lines, notes deleted sale T-004 displays $0.00, and captions Figure 25 with line total = quantity × unit price. It does not define an empty active sale; its $0.00 behavior above is an owner-approved inference, not a quoted guide rule.
- Inactive sale row: visible “Inactive” badge for authorized Admin only; Restore only with restore right. Do not expose soft-deleted line items without their view-deleted right.
- A user lacking payment rights must not receive total/paid/balance values or related report details.

## States, privacy, responsive/accessibility

Loading options, empty option list, no search matches, empty sale (no line items), stale/inactive linked record, unavailable historical price, form validation, duplicate transaction, permission denial, server/network error and success all need distinct copy/actions. Keep entered data on recoverable errors. Use a field-level quantity error and a visible line total; never silently alter price.

Financial and customer data are business-sensitive. Only request/return fields allowed by server rights; avoid exposing values in hidden controls or client logs. Use semantic forms, explicit labels, required indicators, table caption/headers, keyboard-operable product selection and buttons, visible focus, live status/error announcements, 44×44 action targets, 46×46 fields, and confirmation before destructive actions. Responsive desktop uses header card plus line table; mobile stacks header fields and converts line rows into labeled cards with quantity/price/total, no body-level horizontal overflow.

## Developer handoff

**Implementing issues:** [#48 — Sales list and New Sale header](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/48), [#54 — Sale details and price-at-sale](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/54), [#64 — Sale soft delete/restore/status/stamp](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/64).
Resolve whether Transaction No. is generated by the database/service or remains user-entered before implementation. This design does not define or grant rights.
