# Sprint task registry

Last successful full-validator snapshot: 2026-12-04T16:29:55Z. It checked 128 registry rows and unique task/issue IDs, 99 canonical PR references (41 merged, 58 open), and 159 issues including PR references; it found 0 errors and 19 warnings. It also inspected 109 unique PRs including related PR references. All 19 warnings are closed historical Sprint 1 issues without a mapped merged task PR. There are no task-branch/PR mismatches or unmerged closing-keyword warnings. Semantic acceptance is not evaluated.

The registry contains 120 unique task issues (S1: 30, S2: 30, S3: 30, S4: 30). Sprint 1 is identified by its S1 task-code prefix; Sprint 2–4 also carry their sprint labels.

Supplemental work outside those original 120 task issues is tracked separately in [supplemental-issues.csv](supplemental-issues.csv) using `SUPP-*` identifiers. Supplemental records do not change the baseline task identifiers, issue count, or per-sprint totals; their validation, publication, integration, and acceptance status remain separate.

Each original or supplemental task has at most one canonical task branch and one canonical task-specific PR. Staging duplicates and broad historical PRs are recorded as related work. The validator rejects multiple canonical PRs, multiple branches, reused branches, and a task branch that differs from its PR head. For task PRs, `candidate_pr_bases` records the expected base as `#PR:branch` (an optional `@SHA` records the base snapshot). Supplemental tasks use `expected_pr_bases` in the same format. It does not assume every PR should target `main`, since stacked PRs are intentional.

Run the focused validator tests with `PYTHONPATH=. python3 tests/test_issue_pr_traceability.py`. Run `python3 scripts/validate_issue_pr_traceability.py` for a live, read-only snapshot; its JSON includes the UTC time, current issue/PR state counts, traceability findings, and an explicit statement that it does not evaluate semantic acceptance.

Supplemental snapshot: eight additional issues are tracked separately (#234, #235, #238, #240, #241, #246, #265, #266). The 120 original task issues remain unchanged; all 30 original Sprint 4 issues (#44–#73) exist. All eight supplemental issues are open and assigned to their role owners. Issue #265 tracks the separate staging integration task formerly mixed with issue #48; its PR is #242. Issue #266 records the verified main-branch gap in core HR table RLS/action guards; branch `s3/issue-266-hr-access` has three DBA-authored commits and PR #267 is OPEN/DRAFT to main at 538fe5d. Its local clean replay passed with 93 HR PASS notices; scoped re-review addressed the birthdate probe finding. It is not merged or accepted.

Role-based author audit at 2026-12-04T16:29:55Z checked 58 open role-coded task PRs and 90 commits, with zero author-name/account mismatches. Task commits match their role owners; `princessbea` maps to GitHub login `princessbearoman`. No merged `main` history was rewritten. All 68 currently open role-labeled issues are assigned to the matching role owner.

Issue state, task-specific PRs, broader related PRs, local branch/worktree, design artifacts, validation, review, integration, and acceptance are separate fields. A closed issue or existing PR does not establish acceptance. Broad PRs #191 and #192 remain closed and unmerged. Superseded duplicate staging PRs #193, #196, #201, #228, and #229 are now closed unmerged; their remote branches remain for history, while #231, #232, #233, #258, and #259 are the canonical task PRs. Open PRs targeting `sprint34/merge-pr` are not integrated into `main`.

Dependencies come from the GitHub issue Prerequisites / coordination text. Task codes are resolved to issue numbers where possible; remaining schema or sprint prerequisites are retained as source text. Missing evidence is explicitly marked not assessed, not mapped, or unverified.

Worker-reported validation is labeled as such and is not independent acceptance. Update the registry from live GitHub after each dependency merge or validation event, keeping review and acceptance status distinct.

Resolved requirement: issues #87 and #100 use the existing `view_job_history` right for both history and saved salary visibility. Add/Edit/Delete remain separate action rights; this design introduces no salary-view or employee-profile-read right.

The design_artifacts field tracks linked design resources and local artifacts. For S3-UIX-04, the owner waived Figma and selected the repository PNG wireframe and handoff as the deliverables.

## Last successful live traceability check

At 2026-12-04T16:29:55Z, the validator checked 128 registry rows with 128 unique task identifiers and issue numbers, 99 mapped PR references (41 merged, 58 open), and 159 issues including PR references. It found 0 errors and 19 warnings, all for closed historical Sprint 1 issues without a mapped merged task PR. Closed issues are not treated as accepted. Semantic acceptance is not evaluated. The full machine-readable report is [traceability-validation.json](traceability-validation.json).

Open Sprint 3 status: 23 task PRs remain open. The read-only audit found no submitted reviews or CI status checks on these PRs; implementation evidence is mixed and none is merged/accepted. Ten original Sprint 3 issues still lack a task-specific PR: #80, #84, #86, #88, #90, #91, #92, #93, #96, and #98. Their code appears partly in the broad staging branch, but that branch does not provide one PR per task. #57's overpayment rule was confirmed on 2026-12-04: reject new receipts above the current sale balance and preserve historical negative balances. PR #260 carries the API write tests; `view_payment` gates receipts and paid/balance values, while `view_sale_detail` governs sale amounts.
