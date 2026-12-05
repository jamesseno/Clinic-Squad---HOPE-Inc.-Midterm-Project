# S4-UIX-03 — Reports and audit PNG wireframes

**Issue:** [#50 — Report screens and audit-viewer design](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/50)

**Fidelity:** Static PNG proposals exported at 2× plus the SVG vector overview in Clinic Squad’s Hope visual direction. No Figma file, app implementation, live report query, PDF export, database access, or permission enforcement is claimed.

## SVG overview and PNG screens

- [Reports and audit overview (SVG)](./s4-issue-50-reports-audit-mockup.svg)
- [Product Master List](./s4-issue-50-product-master.png)
- [Active Employees](./s4-issue-50-active-employees.png)
- [All Employees](./s4-issue-50-all-employees.png)
- [Employee Job History](./s4-issue-50-employee-job-history.png)
- [Top Customers](./s4-issue-50-top-customers.png)
- [Top Products (PNG)](./s4-issue-50-top-products.png)
- [Top Products vector source (SVG)](./s4-issue-50-top-products.svg)
- [Top Sales](./s4-issue-50-top-sales.png)
- [Superadmin Audit Log](./s4-issue-50-audit-superadmin.png)
- [Report and audit access/empty states](./s4-issue-50-report-access-and-empty-states.png)

## Source and integration boundary

- The assigned worktree is based on main at 79d4729b0f242b0b21d9fe3610a55c8eb4a956fb.
- PR #210 is open, non-draft, unmerged, and targets `sprint34/merge-pr`. Its original handoff describes `/reports` and `/audit` behavior in that staging context; this task does not verify that implementation on main.
- No report route, API response, database query, RLS rule, report permission, audit record, Print action, or Save as PDF action was exercised.
- All people, products, dates, salaries, sales totals, actors, and identifiers in the PNGs are illustrative. Currency and numeric format are examples only.

## Report filters and read-only columns

| Report | Filters shown | Example result columns |
|---|---|---|
| Product Master List | As-of date, product search | Product No., Product, Category, Unit Price, Status |
| Active Employees | As-of date, employee search | Employee No., Employee, Current Job, Department, Hire Date |
| All Employees | As-of date, Status | Employee No., Employee, Current Job, Department, Status |
| Employee Job History | Employee selector, From, To | Effective Date, Job, Department, Salary when authorized |
| Top Customers | From, To, Top N | Rank, Customer, Sales Count, Sales Total |
| Top Products | From, To, Top N | Rank (1 = highest sales amount), Product, Units Sold, Sales Amount |
| Top Sales | From, To, Top N | Rank, Transaction No., Date, Customer, Employee, Sale Total |
| Superadmin Audit Log | From, To, Action, Table, Actor | When, Table/Action, Record, Actor, collapsed Change Details |

The Student Guide §3.7 Figure 30 labels this report “Top Products by Sales Amount”; its example ranks P-001 at $412.50/30 units above P-005 at $235/100 units. The original HOPE prototype also sorts by amount descending. Units Sold remains visible as a separate measure. The report-access state uses the ACCESS DENIED label, distinct from the separate No report results empty state.

All report results are read-only. Print and Save as PDF appear on the authorized result screens; hide or disable exports when access is denied or the result is empty. The common state sheet distinguishes no results from denied access and shows an audit-empty state separately from the non-Superadmin denial.

## Empty, denied, and sensitive-data states

- Product Master List: No products match the as-of date and search.
- Active Employees: No active employees match the as-of date and search.
- All Employees: No employees match the selected as-of date and status.
- Employee Job History: No history rows match the selected employee and date range. If no selectable employees are available, explain that; do not run an unfiltered history report.
- Top Customers, Top Products, and Top Sales: No rows match the selected date range and Top N.
- Employee Job History and saved salary values are returned and shown only when the applicable report/history access permits them. Without that access, return neither history rows nor salary values, including in print/PDF output.
- Audit access is Superadmin-only. Other accounts receive no audit rows or export data. A permitted Superadmin with no matching events sees an empty state, not an access error.
- Do not infer permission from a role label or one report right. Exact report-right names and server enforcement are outside this static design task.

## Aggregate and audit handling

Top Customers, Top Products, and Top Sales must honor the approved S4-UIX-01 / issue #45 contract: if a sale aggregate is NULL/incomplete because an active line lacks an eligible sale-date price or has NULL quantity, do not replace it with a partial sum. The screenshots use complete illustrative totals; the API contract must decide whether incomplete rows are excluded or labeled.

Audit changes are collapsed by default and must be policy-redacted before display or export. Keep the viewer read-only, do not use raw JSON as the primary presentation, and enforce Superadmin access in the trusted API/database layer.

## Accessibility and responsive behavior

- Filter fields in the PNG sources are 56px high; actions are at least 48px high. Labels are visible and table columns are named.
- Keep focus visible, filters keyboard-operable, results announced after loading, and empty/access-denied/error states distinct in implementation. Audit change details should use a keyboard-operable expandable control with an accessible name and expanded state.
- These are desktop compositions. At narrow widths, stack filters and use labeled result cards or a contained horizontal-scroll table; do not create body-level horizontal overflow.

## Implementation handoff

Related implementation issues: [#58 — Reports module part 1](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/58), [#60 — Reports module part 2](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/60), and [#70 — Superadmin audit log viewer](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/70).

Confirm report-right names, filter semantics, Top N limits, employee options, currency/precision, printable fields, salary redaction, and audit redaction with the API/data owner before implementation. No app code, commit, push, PR, merge, or Figma work was performed.
