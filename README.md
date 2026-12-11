# Clinic Squad — HOPE Inc. ERP

Clinic Squad built the HOPE Inc. enterprise resource planning web app for its midterm project. The app brings inventory, pricing, sales, customer accounts, employee records, reports, and workspace administration together. Staff see the tools available to their role and individual permissions.

[Open the live HOPE Inc. ERP](https://clinic-squad-hope-inc-project.vercel.app/)

## Getting around

| Area | What you can do |
| --- | --- |
| Account access | Sign in with a password or Google, create an account, verify your email, and reset a forgotten password. Use **Profile** in the top-right to see your account details. |
| Dashboards | Open **Dashboard Overview**, **Inventory Dashboard**, or **Sales Dashboard**. With edit permission, change the title and choose, show, hide, or reorder widgets. |
| Products and inventory | Search by product name or SKU, add or update products, manage stock, and open **Update pricing** for price changes. **Product History** shows deleted products. **Archive History** shows archived products. Each history has its own viewing permission. Superadmins can restore entries to the active catalog. |
| Pricing | Set base prices with effective dates, sale prices, and tax rates from Products. Review dated price history, manage quantity discounts, and apply bulk price updates where permitted. **Calculate price** shows the eligible discount and tax for a quantity. |
| Customers and balances | Search and manage customer records. Open **Customer balances** from Sales & Orders to review outstanding amounts and the associated transactions. |
| Sales and orders | Create and edit sales, manage line items and payments, review transaction history, and download invoice PDFs in **Sales & Orders**. Invoice totals come from the stored transaction. |
| Employees | Search employee records and filter by department or job. Open **Job History** on an employee to view, add, edit, or archive assignments according to your rights. Jobs and departments have their own management screens. |
| Reports | Choose Top Customers, Top Products, Top Sales, Product Master List, Active Employees, All Employees, or Employee Job History. Follow the filter instructions on the page, select **Run report**, and use **Print / Save as PDF** for the displayed results. |
| User Management | Review signup requests, manage accounts, and grant individual rights. |
| System Audit and Settings | Review logged activity such as permission, dashboard, product, and price changes. Superadmins can manage workspace settings, module availability, and default viewing rights for Users. |

Supported search fields offer suggestions as you type. Workspace management tables have numbered pages, a matching record count, and a 10, 25, or 50 rows-per-page selector. The **Job** and **Department** filters can be combined on Employees, User Management, Orders, the Sales dashboard, and Audit. Orders and sales metrics use the assignment effective on the sale date. Audit captures the actor’s assignment for new entries, and older entries remain visible in the unfiltered list.

### Operations

- **Sales and Collections** shows sales recorded in the selected period, payments received in that period, and outstanding balances for matching sales. Filter before exporting the displayed sales or matching payment and customer records to CSV.
- **Inventory movements** track opening counts, receipts, returns, and adjustments. Sale lines deduct tracked stock. Reducing or removing a line reverses the affected quantity. A product can be sold before stock tracking is initialized.
- **Purchase orders** support partial deliveries. Record each delivery as it arrives to add units to stock. Delivery history records the quantity, time, and staff member. Cancelling the outstanding quantity preserves units already received.
- **Approvals** let authorized staff request a dated price change or a sale void. Another authorized manager can approve or reject the request.
- **Offboarding** immediately blocks the selected account and records the departure. Run it for each workspace account the departing employee holds.

## Accounts, roles, and security

Email signup sends a six-digit verification code. Google signup uses the verified Google email. Applicants remain pending until an authorized manager approves the request. Invitations support first-time password setup, and password reset links are single-use and expire after 30 minutes.

| Role | Workspace access |
| --- | --- |
| User | Uses the modules and actions granted in **Manage rights**. The initial setup grants no module rights to Users. A Superadmin can enable default viewing rights. |
| Admin | Manages standard User accounts and their individual rights, approves verified standard User requests, and performs business actions available to the role. |
| Superadmin | Manages Admin and User accounts, global settings, and role defaults. Can approve eligible requests as Admin and restore removed products. |

Effective rights come from the account’s role and individual grants in Supabase. **Manage rights** has separate controls for dashboard viewing and editing, adding and deleting products, viewing Product History and Archive History, and other module actions. Changes to grants are recorded in the audit log.

Supabase Auth manages password hashing. The app enforces account status, access rights, and write validation on the server. PostgreSQL Row Level Security and database permissions protect records. The production app uses HTTPS, secure HttpOnly session cookies, a Content Security Policy, same-origin checks for write requests, and rate limits on password login. The Supabase service-role key is server-only.

## Local development

The stack is Next.js 16 with the App Router, React 19, TypeScript, CSS Modules, and Supabase Auth and PostgreSQL. Production is hosted on Vercel. Use Node.js 22 to match CI.

1. Install dependencies with `npm ci`.
2. Copy [`.env.example`](./.env.example) to `.env.local`. Use a development Supabase project for local testing.
3. Apply the migrations in timestamp order. For a fresh database, apply the seed after the migrations. For an existing project, apply only pending migrations. See the [Supabase setup guide](./supabase/README.md) for the CLI and SQL Editor workflows.
4. Run `npm run dev` and open <http://localhost:3000>.

| Environment variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase publishable or anon key used by the browser |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key for privileged operations and trusted scripts |
| `APP_ORIGIN` | Exact app origin used for redirects. Use `http://localhost:3000` locally and the canonical HTTPS address in production. |
| `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED` | Set to `true` to show Google sign-in and signup, or `false` to hide them. |

Keep `.env.local` and service credentials out of Git.

### Configure email and Google authentication

1. In Supabase Auth, enable email confirmation, set the email OTP length to six digits, install the [signup email template](./supabase/templates/confirm-signup.html), and configure custom SMTP.
2. To use Google, create a **Web application** OAuth client in Google Cloud. Set its authorized redirect URI to `https://<project-ref>.supabase.co/auth/v1/callback`.
3. In Supabase **Authentication → Sign In / Providers → Google**, enable the provider and enter the Google client ID and secret. Keep the client secret in Supabase.
4. In Supabase **Authentication → URL Configuration → Redirect URLs**, allow the exact `<APP_ORIGIN>/api/auth/google/callback`. The live callback is `https://clinic-squad-hope-inc-project.vercel.app/api/auth/google/callback`.
5. Enable the Google buttons for the target build and verify both sign-in and signup on the configured origin.

### Deployment

Apply pending Supabase migrations before deploying app code that depends on them. In particular, `20261211043500_login_rate_limits.sql` supplies the password login limiter and `20261211043600_revoke_anonymous_business_access.sql` removes anonymous access to the covered business tables. Configure the canonical `APP_ORIGIN` in Vercel. The production sign-in page redirects alternate Vercel addresses to that origin.

For local UI testing, an optional demo script adds fictional management records to a loopback Supabase project after the migrations and base seed.

```sh
node --env-file=.env.local scripts/seed-management-demo.mjs
```

## Verification

```sh
npm run lint
npm run typecheck
npm run build
npm run verify:seed
```

With the development app and database running, use the verification commands against disposable test accounts.

| Command | Coverage |
| --- | --- |
| `npm run verify:registration` | Signup, email verification, and pending-account rules |
| `npm run verify:auth` | Login, logout, sessions, and first-password setup |
| `npm run verify:reset` | Password reset, expiry, and reuse prevention |
| `npm run verify:users` | User listing and profile updates |
| `npm run verify:approval` | Approval and account blocking rules |
| `npm run verify:rights` | Individual rights assignment and auditing |
| `npm run test:smoke` | Sign-in through the dashboard and module access |

See the [database tests](./supabase/README.md#running-the-database-tests) for SQL verification and the [testing documentation](./docs/testing) for test plans and results.

## Repository map

| Path | Contents |
| --- | --- |
| [`app/`](./app) | Next.js pages and route handlers for auth, dashboards, operations, products, sales, employees, reports, and user administration |
| [`components/`](./components) | Workspace navigation, profile UI, tables, dialogs, and search controls |
| [`lib/`](./lib) | Supabase clients, permission checks, validation, and business logic |
| [`supabase/`](./supabase) | Migrations, seeds, email templates, and SQL tests |
| [`scripts/`](./scripts) | Verification, demo seeding, and account provisioning |
| [`docs/`](./docs) | Sprint records, testing documentation, and the [Team Agreement](./docs/Team%20Agreement.md) |

## Clinic Squad team

| Name | Role |
| --- | --- |
| Izer Czerafin Molina | DB Admin |
| Michael James Seño | Scrum Master |
| Nathalie Julianne Alancado | UI/UX |
| Princess Bea Roman | Developer |
| Stefanie Viernes | Tester |
