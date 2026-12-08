# HOPE ERP student guide comparison

This compares the checked-out HOPE ERP with the 18-page *Hope, Inc. ERP — Student Guide*. Page numbers refer to the PDF footer. The comparison is based on the application routes, screens, database migrations, and seed data.

| Area | What HOPE already had | What changed or is still missing |
| --- | --- | --- |
| Sign-in and roles (§1.2, §3.1, pp. 2, 6–7) | Registration, approval, Supabase sign-in, password reset, blocking, and three account roles. | The guide shows Admin with broad access. HOPE grants Admin Customer and Product access plus Sales, payment and Employee management actions by default. Other rights can be assigned individually. |
| Overview (§3.2, p. 7) | Role- and rights-based navigation, workspace counts, and Operations summaries backed by the database. | Overview adds live active customer and product counts, open purchase orders, and month-to-date revenue. Each card follows the associated module's permissions. |
| Customers (§3.3, p. 8) | Search, add, edit, soft delete, restore, and privileged Status and Stamp. | The core workflow is present. |
| Products and prices (§3.4, pp. 8–9) | Product management, current price, effective-dated price history, and permission-based actions. | The core workflow is present. |
| HR lookups (§3.5, pp. 9–11) | Jobs and Departments screens and endpoints. | Added permission-aware links and tabs for Employees, Jobs, and Departments. Departments now uses the database's permitted write-return columns and shows Status and Stamp to managers. |
| Employees and job history (§3.5, pp. 9–11) | Employee list and search, employee write endpoints, and permission-checked job history endpoints. | Employees now supports Add, Edit, separation dates, Archive, Restore, and per-employee Job History according to account rights. Staff with the matching Job History rights can add, edit, or archive effective-dated assignments. Salary visibility requires View Job History. |
| Sales (§3.6, pp. 11–13) | Automatically numbered sale headers, customer and employee selections, line items with historical prices, totals, and void/restore. | Accounts with Edit Sale can correct the saved date, customer, or employee. Date changes reprice lines and check existing payments. Admins and Superadmins can view Sale Detail status and stamps and restore inactive lines. |
| Reports (§3.7, pp. 13–15) | All seven SQL report functions and rights existed. | Added a Reports page with permission-based selection, ranking dates and Top N, employee-number lookup for job history, and browser printing or PDF export of the displayed page. |
| User management (§3.8, pp. 15–17) | Account actions, block/unblock, approvals, and per-module rights. HOPE also supports employee offboarding through account removal. | The existing role boundaries and individually assigned rights continue to apply. |
| Payments (§4.2, p. 17) | Payment database functions and an API for receipts and balances. Operations can display collections and outstanding balances. | Sale Detail now lets accounts with Add Payment enter an official receipt number, date, and amount. View Payment shows receipts and the current balance. Admins and Superadmins can view receipt status and stamps, void receipts and restore them when the remaining balance allows it. |
| System Settings (§1.2, §3.2, pp. 2, 7) | Superadmin account management and Audit history. | The guide shows a Superadmin-only System Settings menu but gives no settings or behaviors for it. System Settings now lets Superadmins set the company name and upload or remove the workspace logo. |

## Reports access

Open **Overview → Reports**, then choose a report and select **Run report**. The report list uses the account's active role and individual rights. Employee Job History requires both **Employee Job History** under Reports and **View Job History** under Human Resources. Choose the browser's **Save as PDF** destination to download the displayed report page.

The application changes reuse the existing report migration `20261202144912_s4_dba_03_authorized_report_queries.sql` and rights catalogue. A Supabase project that already has them needs no new SQL for these changes.

The guide uses sample prices and dashboard counts. The application continues to use HOPE's database values and retains the existing Inventory, Purchase Orders, Deliveries, Approvals, Audit, and theme tools.

## Verification

The production build and 46 repository JavaScript tests passed. A local browser check covered the Reports list, denied reports, date validation, pagination, dark mode, print layout, and mobile HR tabs. The browser used synthetic data. The report SQL checks passed in a local database with the legacy same-date job-history fixture enabled inside its test transaction. A separate older audit SQL check still expects a catalogue grant for Audit, while the current Audit screen checks the Superadmin role.
