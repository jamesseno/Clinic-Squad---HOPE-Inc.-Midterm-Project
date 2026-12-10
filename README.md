# Clinic Squad — HOPE Inc. ERP

The **HOPE Inc. ERP web application**, built by Clinic Squad for our midterm project. It pairs a modern Next.js front end with Supabase (Postgres + Auth) and enforces per-user, per-action access rights rather than blunt role checks.

## Team

| Role | Member |
| --- | --- |
| DB Admin | Izer Czerafin Molina |
| Scrum Master | Michael James Seño |
| UI/UX | Nathalie Julianne Alancado |
| Developer | Princess Bea Roman |
| Tester | Stefanie Viernes |

---

## What the app does

| Area | Screen | What you can do |
| --- | --- | --- |
| Accounts | `/` (sign in), `/register-evidence`, `/set-password` | Register, sign in, set a first password, reset a forgotten password |
| Overview | `/dashboard` | See your profile, role, module list, and live user counts |
| Customer | `/customers` | Search, filter, add, edit, soft-delete, and restore customers |
| Product | `/products` | Search, filter, add, edit, soft-delete, and restore products; view and manage dated price history and the price as of any date |
| Sales | `/sales`, `/sales/new` | Search transactions, view calculated totals, and create a sale header with active customer and employee choices |
| Administration | `/users` | Approve pending accounts, block/unblock or delete users, assign per-user rights |

Admins can approve pending standard Users. Superadmins can also approve accounts as Admins.

Every customer, product, and price action is checked against the signed-in user's effective rights (role grants plus per-user grants) on the server **and** enforced again by Postgres Row Level Security.

## Operations

Open **Operations** from Overview to see the tools available to your account.

- Sales and Collections shows sales dated within the selected period, payments received during that period, and current unpaid balances for matching sales. Notifications link to overdue sales and pending account approvals when the viewer has access.
- CSV exports include the shown sales and up to 100 matching payment or customer rows. Use search and date filters to narrow the exports.
- Inventory uses a movement ledger. Record the opening count as an adjustment, including a zero count if needed. Sale lines automatically deduct stock, and reducing or removing a line reverses its quantity. Enter receipts, physical returns outside a sale correction, and count adjustments manually. Migration preserves existing stock counts and does not replay old sales. Products without an opening count can still be sold without tracking stock.
- Use **Create order** on a low-stock product to record a purchase order. Enter one product, a supplier name, and a quantity. Record each delivery as it arrives to add it to stock. The order closes when fully received. Cancelling the outstanding quantity keeps units already received in stock. Use **View deliveries** to see when each receipt was recorded, its quantity, and who recorded it. Purchase orders require product edit access.
- Staff with the relevant access can request a dated price or a sale void. A different authorized manager can approve and apply the request or reject it. Sale voids still follow the existing sales lifecycle checks.
- Offboarding immediately blocks the selected account and records the departure and manager. It links the account using an existing employee number if needed. Run it for each workspace account the departing employee holds.

Apply the Operations migration in Supabase before opening this page in a deployed environment.

## Tech stack

- **Next.js 16** (App Router, Turbopack) with **React 19** and TypeScript
- **Supabase**: Postgres, Auth, and Row Level Security
- CSS Modules, no UI framework
- Node.js 20.9 or newer

---

## Getting started

### Requirements

- Node.js 20.9 or newer and npm
- Access to the team's Supabase project

### 1. Install dependencies

```powershell
npm install
```

### 2. Configure the environment

Copy `.env.example` to `.env.local` and fill in the values:

```powershell
Copy-Item .env.example .env.local
```

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL (safe for the browser) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon/publishable key (safe for the browser) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-only.** Used by trusted scripts and the verification suite. Never expose it in a `NEXT_PUBLIC_` variable |
| `APP_ORIGIN` | Origin used for auth redirects, e.g. `http://localhost:3000` |
| `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED` | Set to `true` after configuring Google OAuth to enable the Google buttons. Defaults to disabled. |

`.env.local` is git-ignored. Never commit keys.

#### Google sign-in and signup

1. In Google Cloud, configure the OAuth consent screen and create an OAuth client of type **Web application**. Add `https://<project-ref>.supabase.co/auth/v1/callback` to its authorized redirect URIs.
2. In Supabase **Authentication → Sign In / Providers → Google**, enable Google and enter the OAuth client ID and secret.
3. In Supabase **Authentication → URL Configuration**, add `<APP_ORIGIN>/api/auth/google/callback` to **Redirect URLs**. Use the exact app origin configured for that deployment.
4. Set `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true` in the app’s deployment environment and rebuild. Keep the Google client secret in Supabase.

Google confirms the applicant’s email. The signup adds a pending standard User for admin approval. Existing active accounts can sign in with their verified Google identity.

### 3. Prepare the database

Migrations and the seed file live in `supabase/`. They must be applied in timestamp order, followed by `supabase/seed.sql`. Full instructions, including the hosted-project workflow and the SQL Editor route, are in [`supabase/README.md`](./supabase/README.md).

Quick check that the catalogue is correct without touching a database:

```powershell
npm run verify:seed
```

### 4. Run the app

```powershell
npm run dev
```

Open <http://localhost:3000>. Supabase client helpers live in `lib/supabase/client.ts` (browser) and `lib/supabase/server.ts` (server); `proxy.ts` refreshes Auth sessions on every request.

---

## Roles and rights

Three roles ship by default:

| Role | Default rights |
| --- | --- |
| `superadmin` | All 40 rights across all five modules |
| `admin` | All nine Customer, Product, and Price rights plus View Sale Detail and Employee management |
| `user` | No module rights until an administrator grants them |

Rights are stored in `rights_catalog` (40 codes: the 36 guide rights plus four S4 Payment rights across Customer, Product, Human Resources, Sales, and Reports), granted to roles through `role_permission`, and granted to individual users through `user_permission`. Effective access is the union of both, so an administrator can extend a user's access without changing their role. The Rights dialog at `/users` manages the per-user grants and records every change in `audit_log`.

Customer rights: `add_customer`, `edit_customer`, `delete_customer`.
Product rights: `add_product`, `edit_product`, `delete_product`, `add_price`, `edit_price`, `delete_price`.
Payment rights: `view_payment`, `add_payment`, `edit_payment`, `delete_payment`.
Sales rights: `add_sale`, `edit_sale`, `delete_sale`, `view_sale_detail`, `add_sale_detail`, `edit_sale_detail`, `delete_sale_detail`.

The Sales routes use the signed-in session. `GET /api/sales` calls the database `sales_list_page` RPC, which checks `view_sale_detail`; header options and creation check `add_sale`. Direct Sales table reads and writes remain revoked. The migration chain requires the employee schema, S4-DBA-01 transaction-total view, S4-DBA-06 audit/parent guards, and database-generated transaction numbers before use. Inactive-sale lifecycle controls remain in the separate S4-DEV-07 task.

---

## API overview

| Route | Purpose |
| --- | --- |
| `POST /api/auth/register` | Create an Auth user plus a pending `app_user` profile |
| `POST /api/auth/login` / `POST /api/auth/logout` | Start and end a session |
| `GET /api/auth/session` | Current active, unblocked user |
| `POST /api/auth/set-password` | Set a first password after an invitation |
| `POST /api/auth/reset/request`, `GET /api/auth/reset/verify`, `POST /api/auth/reset/confirm` | Single-use, hashed password reset flow |
| `GET /api/dashboard` | Profile, role, modules, and counts |
| `GET/POST /api/customers` | List/search customers; create one |
| `GET/PATCH/DELETE/POST /api/customers/[custno]` | Read, edit, soft-delete, and restore a customer |
| `GET/POST /api/products` | List/search products with price as of a date; create one |
| `GET/PATCH/DELETE/POST /api/products/[prodcode]` | Read, edit, soft-delete, and restore a product |
| `GET/POST /api/products/[prodcode]/prices` | Price history; add a price |
| `PATCH/DELETE/POST /api/products/[prodcode]/prices/[effdate]` | Edit, soft-delete, and restore a price entry |
| `GET/POST /api/sales` | List/search sales, load eligible header options, and create a sale header |
| `GET/POST /api/users`, `GET/PATCH /api/users/[id]` | User administration |
| `POST /api/users/[id]/approve`, `/status`, `/rights` | Approval, block/unblock, and per-user rights |
| `DELETE /api/users/[id]` | Permanently remove an account and its workspace access |

All data routes return `Cache-Control: no-store`, reject unauthenticated callers with `401`, reject missing rights with `403`, and return `503` with a clear message when the database is missing the business tables (an unmigrated environment).

### Soft delete

Customers, products, and prices are never hard-deleted. Deleting sets `is_deleted = true`; `*_active` views expose only live rows. Deleted rows are hidden from lists unless the caller holds the matching delete right and asks for `includeDeleted=true`, and they can be restored from the same screen. A database guard blocks deleting a record that still has active child records (for example, a product with sales lines).

### Price history

Prices are stored per product and effective date. The products list shows the price as of the selected date, and `product_price_as_of(prodcode, date)` resolves the same value in SQL for reports.

---

## Checks and verification

```powershell
npm run lint
npm run typecheck
npm run build
```

With the dev server running and `.env.local` configured:

| Command | Verifies |
| --- | --- |
| `npm run verify:seed` | Roles, modules, and the 40-right catalogue (offline) |
| `npm run verify:registration` | Registration and pending-account rules |
| `npm run verify:auth` | Login, logout, session, blocked/pending denial, first password |
| `npm run verify:reset` | Password reset request/verify/confirm, expiry, reuse |
| `npm run verify:users` | User listing and profile updates |
| `npm run verify:approval` | Approval and block/unblock rules |
| `npm run verify:rights` | Per-user rights assignment and audit |
| `npm run test:smoke` | Sign-in through the dashboard and module access |

Database tests in `supabase/tests/` are self-verifying: each runs inside a transaction that is rolled back, prints PASS/FAIL per case, and raises on failure. Run them from the Supabase SQL Editor or with `psql`. See [`supabase/README.md`](./supabase/README.md#running-the-database-tests).

---

## Project structure

```
app/                 App Router pages and API routes
  api/               Auth, dashboard, customers, products, users endpoints
  customers/         Customer workspace
  products/          Product workspace
  sales/             Sales list and new-header workspace
  users/             User administration
components/          Shared client components (workspace shell, modals)
lib/                 Supabase clients, access checks, validation, helpers
supabase/            Migrations, seed, verifier, and SQL tests
scripts/             Verification and provisioning scripts
docs/                Sprint documentation, test evidence, and issue records
```

---

## Documentation

- [`supabase/README.md`](./supabase/README.md) — migrations, seed, hosted setup, SQL tests
- [`docs/testing/`](./docs/testing) — test plans, cases, regression results, and defect reports
- [`docs/sprint2/`](./docs/sprint2) — Sprint 2 issue records and implementation evidence
- [`docs/Team Agreement.md`](./docs/Team%20Agreement.md) — team working agreement

### Workspace management

Open **Workspace management** from the sidebar to access configurable dashboards,
the product catalog and inventory, pricing, and orders. User Management and
System Audit retain their account and audit tools from the same navigation.
The numbered tables report the matching total and support 10, 25, or 50 records
per page. Department filters use the assigned department for catalog items,
the employee’s department on the sale date for orders, linked employee
departments for accounts, and the acting employee’s recorded department for
new audit entries. Historical entries without department data remain
available in the unfiltered audit list.

The Job and Department filters can be combined on Employees, User Management,
Orders, the Sales dashboard, and Audit. Employees and linked user accounts use
the current assignment. Orders and sales metrics use the assignment effective
on the sale date. Audit captures the actor's job when each new entry is written.
Older entries remain available with **All jobs** selected.

Apply `20261210100000_workspace_management.sql` followed by
`20261210101000_workspace_updates.sql` and
`20261210102000_workspace_job_filters.sql` before deploying. The feature adds
separate view and edit rights for Overview, Inventory, and Sales dashboards.
Assign them through **User Management → Rights**. A Superadmin can preview
the default permissions of User and Admin in the management header. Preview
uses its own read scope and disables writes without changing the signed-in role.

New pricing and stock changes refresh open management dashboards. Base-price
overrides use the existing effective-date price history. **Calculate price**
applies the best currently eligible quantity discount to the advertised price
and calculates tax. Generated invoices use the amounts from the existing sales
transaction record.

For local demonstration only, run this after the migrations and base seed:

```sh
node --env-file=.env.local scripts/seed-management-demo.mjs
```

It adds 30 fictional User profiles, 30 sample products assigned to departments,
and 30 quantity-discount rules. It requires a loopback Supabase project.
