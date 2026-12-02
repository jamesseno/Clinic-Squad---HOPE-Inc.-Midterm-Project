# S3-SM-02: Re-prioritize any Sprint 2 carryover

Issue: [#78](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/78)
Owner: Michael James M. Seño (`jamesseno`)
Target: Sprint 3, day 3
Snapshot: 2026-12-02T16:40:43Z

## Prerequisites and planning board

- [Issue #74](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/74) is OPEN, assigned to `jamesseno`, and remains the S3-SM-01 prerequisite.
- [Issue #133](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/issues/133) is CLOSED. Closure alone does not verify all Sprint 2 exit checks or deliverables.
- The [30-task Sprint 3 Markdown board](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/blob/75ec0dfa3f24512fd7ecfc47f6916eac75e158bf/docs/sprint3/issues/issue-74.md) in [PR #231](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/231) lists 30 planned tasks, including S3-SM-02 / #78. PR #231 is OPEN/draft to `main` at `79d4729b0f242b0b21d9fe3610a55c8eb4a956fb`; BATOTS2007 is requested and no review or status checks are reported. It is a Markdown plan, not a populated GitHub Project.
- GitHub Project [#1](https://github.com/users/jamesseno/projects/1) is private and owned by `jamesseno`. Its live item list contains 123 items: 120 original tasks, two integration blockers (PRs #191 and #192), and one supplemental issue (#234). Sprint totals are 30/30/31/32 for S1–S4. Issue #78 is listed as an S3 original task with status `Todo`; no item is classified as carryover.

## Carryover review

The GitHub query for open issues with the `sprint-2` label returned no issues at 2026-12-02T16:40:43Z. This does not substitute for checking closed Sprint 2 issue history or verifying deployed behavior.

| Item | Current evidence | Disposition | Named owner / next action | Sprint 3 schedule effect |
|---|---|---|---|---|
| Open Sprint 2 issue backlog | Open issues with the `sprint-2` label: none in the 2026-12-02T16:40:43Z GitHub query; closed Sprint 2 deliverables still need review | No open issue-level carryover identified; do not infer closed work is complete | Scrum Master — Michael James M. Seño (`jamesseno`): reconcile closed Sprint 2 deliverables and record any gaps | No date change is evidenced by the empty open-issue query; gaps in closed work could delay Sprint 3 entry |
| Customer/Product/Price History availability | Existing implementation is in the repository; hosted behavior is unverified | Gate Sprint 3 integration on regression and environment checks | Developer — Princess Bea F. Roman; Tester — Stefanie Viernes: run the available regression in a non-production environment | Dependent Sprint 3 integration remains gated; no revised date is evidenced |
| HR/Sales integration PRs | [PR #191](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/191) and [PR #192](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/192) are CLOSED and unmerged | Do not count as delivered to `main`; recover required changes through reviewed issue-specific PRs | Developer — Princess Bea F. Roman; Tester — Stefanie Viernes; Scrum Master — Michael James M. Seño: track recovery and verification | Recovery can block HR/Sales integration; no revised date is recorded |
| Hosted auth, invitation/reset, and Supabase behavior | Hosted database, authentication, SMTP, invitation/reset, and backup/restore behavior remain unverified | Block hosted sign-off; do not infer success from local builds | DB Admin — Izer Czerafin C Molina; Scrum Master — Michael James M. Seño: coordinate non-production validation and record evidence | Hosted sign-off remains blocked pending access and results; no target-date change is established |

## Priority decision

1. Keep security, privacy, and data-integrity defects ahead of visual polish.
2. Resolve migration and effective-date validation before relying on HR records.
3. Keep all work tied to its official issue and owner; do not silently relabel unfinished tasks as Sprint 2 completion.
4. Preserve open blockers for the Sprint 3 midpoint and exit reports until evidence exists.

## Status and issue #78 acceptance checks

The carryover rows now name an owner, disposition, and explicit Sprint 3 schedule effect. Functional carryover verification remains open; no Sprint 2 issue is being reopened or marked complete by this note.

- **Check 1 — carryover owner, disposition, and schedule impact:** documented in the table above; independent teammate review is still pending.
- **Check 2 — separate carryovers from the 30 planned Sprint 3 tasks:** this document lists the carryover review separately from the 30-task Markdown plan. The live Project contains all 30 planned S3 tasks plus the #191 integration blocker; #78 is marked `Todo` as an original task, and no separate carryover item is classified on the board. Keep this check open until the owner accepts that no open Sprint 2 issue needs a separate board item or classifies any carryover found in the closed-issue review.
- **Check 3 — teammate-reviewed and merged task PR:** not met. [PR #233](https://github.com/jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project/pull/233) remains OPEN/draft on `main`, with BATOTS2007 requested and no review or status checks. The remote head remains `9214f202220545fd2ac4810b80a27e2d6a288893`; this local correction is not published. Keep issue #78 open and unaccepted.
