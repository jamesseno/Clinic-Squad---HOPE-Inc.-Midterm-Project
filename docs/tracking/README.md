# Sprint task registry

Snapshot: 2026-12-02T17:32:45Z. Source: live GitHub issue and PR metadata for jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project, current worktree metadata, and observed validation results from this run.

The registry contains 120 unique task issues (S1: 30, S2: 30, S3: 30, S4: 30). Sprint 1 is identified by its S1 task-code prefix; Sprint 2–4 also carry their sprint labels.

Supplemental work outside those original 120 task issues is tracked separately in [supplemental-issues.csv](supplemental-issues.csv) using `SUPP-*` identifiers. Supplemental records do not change the baseline task identifiers, issue count, or per-sprint totals; their validation, publication, integration, and acceptance status remain separate.

For task PRs, `candidate_pr_bases` records the expected base as `#PR:branch` (an optional `@SHA` records the base snapshot). Supplemental tasks use `expected_pr_bases` in the same format. The read-only validator compares each mapped PR with its recorded target, reports a mismatch as an error, and warns when the registry lacks an expected target; it does not assume every PR should target `main`, since staging and stacked PRs are intentional.

Run the focused validator tests with `PYTHONPATH=. python3 tests/test_issue_pr_traceability.py`. Run `python3 scripts/validate_issue_pr_traceability.py` for a live, read-only snapshot; its JSON includes the UTC time, current issue/PR state counts, traceability findings, and an explicit statement that it does not evaluate semantic acceptance.

Supplemental snapshot: six additional issues are now tracked separately (#234, #235, #238, #240, #241, #246). The 120 original task issues remain unchanged. All six supplemental issues are open; their PR, validation, integration, review, and acceptance states are recorded independently in the supplemental CSV.

Role-based author audit: the earlier 43 remote task/integration refs and 38 staging PR diffs were checked; this refresh also checked 52 open role-coded PRs (68 commits) plus supplemental PR #236 (1 commit), with zero author mismatches. New or refreshed heads #203 (nathaliejulialancado), #233/#254 (jamesseno), #251 (princessbea), #252/#253 (BATOTS2007), and registry work #250 (jamesseno) match their task roles; their committers are jamesseno. Closed, unmerged PRs #195, #226, and #227 also retain the expected Scrum/DBA authors; original branches and histories are preserved. The protected `main` history was not rewritten; its historical author fields remain as recorded. The Developer author name `princessbea` maps to GitHub login `princessbearoman`. A live assignment audit found 126/126 registered issues present and assigned to their expected task-role owner; the stale #21 registry assignee was corrected to `stfnviernes-afk`.

Issue state, task-specific PRs, broader related PRs, local branch/worktree (including related review/correction worktrees), design artifacts, validation, review, integration, and acceptance are separate fields. A closed issue or existing PR does not establish acceptance. Broad PRs #191 and #192 are recorded separately where the inventory shows overlap; they are closed and unmerged, and are not treated as task-specific or integrated. Superseded drafts #195, #226, and #227 were closed unmerged after #254, #253, and #252 were verified; their original branches and histories are preserved. Open PRs targeting sprint34/merge-pr are not integrated into main.

Dependencies come from the GitHub issue Prerequisites / coordination text. Task codes are resolved to issue numbers where possible; remaining schema or sprint prerequisites are retained as source text. Missing evidence is explicitly marked not assessed, not mapped, or unverified.

Worker-reported validation is labeled as such and is not independent acceptance. Update the registry from live GitHub after each dependency merge or validation event, keeping review and acceptance status distinct.

Resolved requirement: issues #87 and #100 use the existing `view_job_history` right for both history and saved salary visibility. Add/Edit/Delete remain separate action rights; this design introduces no salary-view or employee-profile-read right.

The design_artifacts field tracks linked design resources and local artifacts. For S3-UIX-04, the owner waived Figma and selected the repository PNG wireframe and handoff as the deliverables.

## Latest live traceability check

At 2026-12-02T17:32:45Z, the validator checked 126 registry rows with 126 unique task identifiers and issue numbers, 96 mapped task PR references (44 merged, 52 open), and 152 issues including PR references. It found 0 errors and 30 warnings: 19 closed historical issues without a mapped merged task PR, and 11 unmerged PRs containing GitHub closing keywords. These findings are preserved; closed issues are not treated as accepted, and closing-keyword warnings remain visible until those PRs merge. Semantic acceptance is not evaluated. The full machine-readable report is [traceability-validation.json](traceability-validation.json).
