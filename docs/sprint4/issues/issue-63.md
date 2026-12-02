# S4-SM-03: Release checklist and live demo

Issue: [#63](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/63)

Role: Scrum Master · Owner: `jamesseno` · Target: Sprint 4, day 8

Snapshot: 2026-12-02T17:15:09Z · Main baseline: `79d4729b0f242b0b21d9fe3610a55c8eb4a956fb`

**Status: planning artifact, not release sign-off.** Add an evidence link, date, and reviewer beside each completed gate. Leave a gate unchecked until the evidence exists.

## Current implementation and PR boundary

The verified `main` baseline is `79d4729b0f242b0b21d9fe3610a55c8eb4a956fb`. It contains Customer, Product, and Administration screens, but no Sales, Payment, Reports, or Audit app pages and no Sprint 4 migration files. Route hints below are provisional; confirm them against implementation merged to `main` before using them in a live demo. This checklist does not establish that any route or screen works.

At 2026-12-02T17:15:09Z, GitHub lists 53 open PRs: 38 target `sprint34/merge-pr`, 10 target `main`, and 5 are dependency-stacked. None has merged to `main`. Staging PR #195 was closed unmerged after main-based checklist draft #254 was verified; its broader staging base was not promoted.

The following open drafts target `main`; the list includes planning, database, security, CI, and recovery work. These are task PRs, not evidence that the described application behavior is integrated.

| PR | Scope | Base | State |
|---|---|---|---|
| [#231](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/231) | S3-SM-01 planning board | `main` | Open draft |
| [#232](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/232) | S4-SM-01 planning board | `main` | Open draft |
| [#233](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/233) | S3-SM-02 carryover plan | `main` | Open draft |
| [#236](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/236) | Cross-spawn lockfile remediation | `main` | Open draft |
| [#237](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/237) | Main/staging CI checks | `main` | Open draft |
| [#239](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/239) | Hosted migration push guard | `main` | Open draft |
| [#248](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/248) | S4-DBA-01 Sales totals | `main` | Open draft |
| [#250](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/250) | S4-SM-06 traceability registry | `main` | Open draft |
| [#253](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/253) | S3-DBA-02 Job History uniqueness recovery | `main` | Open draft |
| [#254](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/254) | S4-SM-03 release checklist and demo plan | `main` | Open draft |

Sprint 4 application and migration work remains local or in unmerged PRs. Hosted database behavior, SMTP delivery, backup/restore, and independent Tester acceptance are unverified. All release and demo gates below remain unchecked. Do not present unmerged routes or screens as working on `main`.

| Demo area | Issues | Related open PRs (snapshot 2026-12-02T17:15:09Z) |
|---|---|---|
| Sales entry, lines, lifecycle | [#48](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/48), [#54](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/54), [#64](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/64) | [#251 Sales list/header](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/251) is an open draft stacked on #248 and covers #48 list/create only; [#248 totals](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/248), [#208 wireframes](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/208), [#219 tests](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/219). Line-item and lifecycle behavior is not merged. |
| Payment and balances | [#57](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/57), [#61](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/61) | [#249 payment balances](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/249) is an open database draft stacked on #248; [#209 wireframes](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/209), [#220 tests](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/220). Payment application routes remain unverified on `main`. |
| Reports | [#58](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/58), [#60](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/60) | [#252 report queries](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/252) is an open draft stacked on #249; [#210 designs](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/210), [#211 handoff](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/211), [#221 tests](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/221). Report application routes and audit-view integration are not on `main`; #227 is closed unmerged and superseded by #252. |
| Audit viewer | [#70](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/70) | [#244 DB06 audit/child guards](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/244), [#228 audit queries](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/228), [#229 audit viewer](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/229), [#221 tests](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/221); all remain unmerged. |
| End-to-end and release regression | [#66](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/66), [#71](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/71), [#72](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/72) | [#222 E2E plan](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/222), [#223 module regression](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/223), [#224 final test sign-off](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/224); all remain open drafts. |

Recheck PR state, exact issue links, and base branches before each release review. Preserve the original issue assignee; each task gets one issue-scoped PR. Final implementation PRs target `main`, receive an independent teammate review, pass required checks, and have resolved review threads. Do not blanket-merge or treat a staging PR as accepted work.

## Release checklist

- [ ] Account for all 30 original Sprint 4 issues in the live task registry; each links to one issue-scoped PR with the original assignee preserved.
- [ ] Every release PR targets `main`, has an independent teammate review, passing required checks, no unresolved requested changes, and a recorded merge state.
- [ ] Update [`README.md`](../../../README.md) after implementation merges so its screens, routes, setup, role behavior, verification commands, and migration sequence match `main`.
- [ ] Review the full migration order and ledger; replay from empty and validate an upgrade in a disposable non-production database. Verify RLS, grants, report queries, audit access, and existing sample data preservation.
- [ ] Do not run `20261118_hope_base_tables_and_sample_data.sql` against an existing database. The setup guide says it is not idempotent; use a new disposable database for a fresh replay.
- [ ] Run the repository checks that exist (`npm run lint`, `npm run typecheck`, `npm run build`, and `npm run verify:seed`) and attach the actual Sprint 4 API, SQL, and browser test evidence from the merged task PRs. Do not substitute local build output for hosted functional results.
- [ ] Verify login and role setup with non-production accounts. `superadmin` has all catalogued rights by default; `admin` defaults to Customer/Product rights; `user` has no module rights by default. Explicitly provision and test only the additional S4 rights needed for each demo account.
- [ ] In an authorized non-production Supabase project, verify the Site URL and `/auth/callback` redirect allow list, SMTP/template delivery, invitation link resolution, and password setup. Record receipt and redirect evidence without storing email addresses, passwords, tokens, or links in this file.
- [ ] Verify allowed and denied page, direct API, database/RPC, and print/PDF access for Sales, each report, salary-bearing Job History, and Audit. Audit viewer access is Superadmin-only; verify denial for Admin and User.
- [ ] Attach a non-production backup and restore/rebuild exercise with the source, date, outcome, and evidence link. No hosted backup/restore exercise or restore-test evidence has been verified at this snapshot.
- [ ] Confirm no unresolved critical security, authorization, privacy, or data-integrity issue remains. Keep release blocked when a required result or external approval is missing.

## Live demo sequence

Run only after the corresponding implementation PRs are merged to `main` and the release gates above pass. Route hints are provisional; use the exact route in the merged app.

1. **Sign in and establish the role boundary** (`/` → `/dashboard`). Use separate non-production Superadmin, least-privilege Admin, allowed User, and denied User accounts. Show which modules/actions each account can access. Do not put account credentials in the demo notes.
2. **Sales list and new sale** (`/sales`, `/sales/new`; issue [#48](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/48), implementation draft [PR #251](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/251), totals [PR #248](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/248), design [PR #208](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/208), tests [PR #219](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/219)). Search a seeded non-production transaction, then create a sale using an eligible Customer and Employee. Show the generated, read-only transaction number and the selected sale date.
3. **Sale detail and line items** (`/sales/[transno]`; issue [#54](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/54)). Add a Product and quantity. Show the unit price effective on the sale date, exclude a future price, and reconcile line and sale totals. Use the authorization and price-history cases in PR #219.
4. **Payment and balances** (Sale detail → Payment and Sale/Customer balance screens; issues [#57](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/57) and [#61](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/61), DB balances [PR #249](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/249), design [PR #209](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/209), tests [PR #220](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/220)). Record a unique official receipt number, date, and valid amount. Show payment history and confirm sale/customer balances reconcile after multiple payments.
5. **Reports** (report catalog → named report results; provisional route `/reports/[report]`; issues [#58](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/58) and [#60](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/60); design [PR #210](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/210), queries [PR #252](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/252), tests [PR #221](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/221)). Show Product Master List, Active Employees, All Employees, Employee Job History, Top Customers, Top Products, and Top Sales. Demonstrate the required employee/date/Top N filters, Print/Save as PDF, and denial without each report's specific right. Verify salary visibility separately.
6. **Audit viewer** (provisional route `/audit`; issue [#70](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/70); DB06 [PR #244](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/244), query [PR #228](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/228), viewer [PR #229](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/229), tests [PR #221](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/221)). As Superadmin, filter entries and inspect only authorized, redacted fields. Repeat with Admin and User and show page/API denial.
7. **Sale lifecycle** (Sales list/detail; issue [#64](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/64), regression [PR #223](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/223)). Show status/stamp, soft-delete and restore, and the expected guard against deleting a sale with protected active child data.
8. **Close with evidence**: show the exact-head CI/test results, migration replay/upgrade record, hosted auth/SMTP proof, backup/restore result, unresolved issues, and release decision. Do not mark technical evidence as independent Tester acceptance; record that acceptance separately.

## Non-production data fallback and recovery

- Use an authorized disposable non-production project. The initial migration creates sample business records; `supabase/seed.sql` seeds roles, modules, rights, and default grants, not the full demo dataset. See [`supabase/README.md`](../../../supabase/README.md).
- The initial migration is non-idempotent and includes cascading drops. Never replay it against an existing hosted database. If fresh data is required, use a new disposable database and follow the reviewed migration order.
- Provision demo identities and S4 rights outside source control. The documented invitation script sends real email; use only approved test inboxes and non-production SMTP settings.
- Use only non-production accounts and data for live steps. If the test database, SMTP, route, or permissions are unavailable, stop the affected live steps. If useful, use the Clinic Squad design handoff ([PR #211](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/211)) as a static design-only reference; it remains unmerged on staging and is not evidence of implementation or approval. Label runtime behavior unverified and keep the release gate blocked. Never use production or real patient data as fallback.
