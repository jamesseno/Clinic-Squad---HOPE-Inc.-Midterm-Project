# Sprint task registry

Last successful full-validator snapshot: 2026-12-03T11:36:16Z. It checked 126 registry rows, 126 unique task and issue IDs, 101 mapped PR references (44 merged, 57 open), and 154 issues including PR references; it found 0 errors and 33 warnings. Semantic acceptance is not evaluated.

The registry contains 120 unique task issues (S1: 30, S2: 30, S3: 30, S4: 30). Sprint 1 is identified by its S1 task-code prefix; Sprint 2–4 also carry their sprint labels.

Supplemental work outside those original 120 task issues is tracked separately in [supplemental-issues.csv](supplemental-issues.csv) using `SUPP-*` identifiers. Supplemental records do not change the baseline task identifiers, issue count, or per-sprint totals; their validation, publication, integration, and acceptance status remain separate.

For task PRs, `candidate_pr_bases` records the expected base as `#PR:branch` (an optional `@SHA` records the base snapshot). Supplemental tasks use `expected_pr_bases` in the same format. The read-only validator compares each mapped PR with its recorded target, reports a mismatch as an error, and warns when the registry lacks an expected target; it does not assume every PR should target `main`, since staging and stacked PRs are intentional.

Run the focused validator tests with `PYTHONPATH=. python3 tests/test_issue_pr_traceability.py`. Run `python3 scripts/validate_issue_pr_traceability.py` for a live, read-only snapshot; its JSON includes the UTC time, current issue/PR state counts, traceability findings, and an explicit statement that it does not evaluate semantic acceptance.

Supplemental snapshot: six additional issues are now tracked separately (#234, #235, #238, #240, #241, #246). The 120 original task issues remain unchanged. All six supplemental issues are open; their PR, validation, integration, review, and acceptance states are recorded independently in the supplemental CSV.

Role-based author audit: the last full audit checked 52 open role-coded PRs (70 task commits) plus supplemental PR #236 (one commit), for 71 commit authors and zero mismatches. A current GraphQL audit then checked all 55 open role-coded PRs and 76 commits; it found zero author mismatches and zero committer mismatches. This includes the three #257 Developer commits by `princessbearoman`, the #256 DBA commit by `BATOTS2007`, and `jamesseno` as committer. Closed, unmerged PRs #195, #226, and #227 retain the expected Scrum/DBA authors and their histories are preserved. The protected `main` history was not rewritten; its historical author fields remain as recorded. The Developer author name `princessbea` maps to GitHub login `princessbearoman`. The last full issue-assignment audit found 126/126 expected assignments; a fresh direct check confirmed #54 is assigned to `princessbearoman` and #59 to `BATOTS2007`.

Issue state, task-specific PRs, broader related PRs, local branch/worktree (including related review/correction worktrees), design artifacts, validation, review, integration, and acceptance are separate fields. A closed issue or existing PR does not establish acceptance. Broad PRs #191 and #192 are recorded separately where the inventory shows overlap; they are closed and unmerged, and are not treated as task-specific or integrated. Superseded drafts #195, #226, and #227 were closed unmerged after #254, #253, and #252 were verified; their original branches and histories are preserved. Open PRs targeting sprint34/merge-pr are not integrated into main.

Dependencies come from the GitHub issue Prerequisites / coordination text. Task codes are resolved to issue numbers where possible; remaining schema or sprint prerequisites are retained as source text. Missing evidence is explicitly marked not assessed, not mapped, or unverified.

Worker-reported validation is labeled as such and is not independent acceptance. Update the registry from live GitHub after each dependency merge or validation event, keeping review and acceptance status distinct.

Resolved requirement: issues #87 and #100 use the existing `view_job_history` right for both history and saved salary visibility. Add/Edit/Delete remain separate action rights; this design introduces no salary-view or employee-profile-read right.

The design_artifacts field tracks linked design resources and local artifacts. For S3-UIX-04, the owner waived Figma and selected the repository PNG wireframe and handoff as the deliverables.

## Last successful live traceability check

At 2026-12-03T11:36:16Z, the validator checked 126 registry rows with 126 unique task identifiers and issue numbers, 101 mapped PR references (44 merged, 57 open), and 154 issues including PR references. It found 0 errors and 33 warnings: 19 closed historical issues without a mapped merged task PR, and 14 unmerged PRs containing GitHub closing keywords. These findings are preserved; closed issues are not treated as accepted, and closing-keyword warnings remain visible until those PRs merge. Semantic acceptance is not evaluated. The full machine-readable report is [traceability-validation.json](traceability-validation.json).

The latest registry maps open draft PRs #255–#260. Direct GitHub checks on 2026-12-03 confirmed #257 (head `45fdb716`, base `s4/dev-01`), #258 (head `d9c5957`, base `main`), #259 (head `25dd7bc`, based on #258's branch), and #260 (head `08227a6`, base `s4/issue-49-payment-balances`); all remain drafts. A local audit across available Sprint 4 refs found zero author-name mismatches: #54/#57/#70 Developer commits use `princessbea`, #56 DBA uses `BATOTS2007`, and Scrum registry commits use `jamesseno`. A broader history scan found one legacy `S1-DBA-06` commit on protected `main` authored by `jamesseno`; it is outside the current S4 task branches and was not rewritten. Issue #57 is implemented in draft PR #260. New over-balance receipts are rejected while existing negative balances remain; Payment receipt and balance values are returned only with `view_payment`. The repository documents the 40-right S4 catalog as the Guide's 36 base rights plus four Payment rights.
