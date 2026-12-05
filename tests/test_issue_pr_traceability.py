import csv
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts.validate_issue_pr_traceability import (
    GitHubCli,
    GitHubEntityNotFound,
    GitHubUnavailable,
    analyze,
    read_registries,
)


REGISTRY_FIELDS = ["task_code", "issue_number", "task_specific_prs", "candidate_pr_bases", "task_branch"]
SUPPLEMENTAL_FIELDS = ["supplemental_id", "issue_number", "commit_pr_status", "expected_pr_bases", "branch"]
REPOSITORY = "jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project"


def registry_row(task_code, issue_number, prs="none mapped by task code", bases="none", branch="none recorded"):
    return {
        "task_code": task_code,
        "issue_number": str(issue_number),
        "task_specific_prs": prs,
        "candidate_pr_bases": bases,
        "task_branch": branch,
    }


def supplemental_row(supplemental_id, issue_number, prs="No commit or pull request reported.", bases="none", branch="none recorded"):
    return {
        "supplemental_id": supplemental_id,
        "issue_number": str(issue_number),
        "commit_pr_status": prs,
        "expected_pr_bases": bases,
        "branch": branch,
    }


def issue(number, state="OPEN"):
    return {"number": number, "title": f"Issue {number}", "state": state, "closedAt": None, "url": f"https://github.com/{REPOSITORY}/issues/{number}"}


def pull(number, *, base="main", head="task/test", state="MERGED", draft=False, body="", refs=(), merged=True):
    return {
        "number": number,
        "title": f"PR {number}",
        "state": state,
        "isDraft": draft,
        "baseRefName": base,
        "headRefName": head,
        "body": body,
        "closingIssuesReferences": [{"number": value} for value in refs],
        "mergedAt": "2026-12-01T00:00:00Z" if merged else None,
        "url": f"https://github.com/{REPOSITORY}/pull/{number}",
    }


class FakeGitHub:
    def __init__(self, issues=None, prs=None):
        self.issues = issues or {}
        self.prs = prs or {}

    def view_issue(self, number):
        if number not in self.issues:
            raise GitHubEntityNotFound(f"Issue #{number} does not exist.")
        return self.issues[number]

    def view_pr(self, number):
        if number not in self.prs:
            raise GitHubEntityNotFound(f"Pull request #{number} does not exist.")
        return self.prs[number]


class TraceabilityValidatorTests(unittest.TestCase):
    def validate(self, registry_rows, supplemental_rows, github):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            registry_path = root / "registry.csv"
            supplemental_path = root / "supplemental.csv"
            for path, fields, rows in (
                (registry_path, REGISTRY_FIELDS, registry_rows),
                (supplemental_path, SUPPLEMENTAL_FIELDS, supplemental_rows),
            ):
                with path.open("w", encoding="utf-8", newline="") as stream:
                    writer = csv.DictWriter(stream, fieldnames=fields)
                    writer.writeheader()
                    writer.writerows(rows)
            records = read_registries(registry_path, supplemental_path)
            return analyze(records, github, repository=REPOSITORY)

    @staticmethod
    def codes(report):
        return {finding["code"] for finding in report["findings"]}

    def test_clean_mapping_reads_both_registries(self):
        report = self.validate(
            [registry_row("S1-DEV-01", 1, "#10 (merged)", "#10:main@79d4729", "task/test (canonical PR head)")],
            [supplemental_row("SUPP-234", 234)],
            FakeGitHub(
                issues={1: issue(1), 234: issue(234)},
            prs={10: pull(10, body="Closes #1", refs=(1,))},
            ),
        )
        self.assertEqual(report["findings"], [])
        self.assertEqual(report["summary"]["registry_rows"], 2)
        self.assertEqual(report["summary"]["unique_registry_issues"], 2)
        self.assertEqual(report["summary"]["semantic_acceptance"], "not evaluated; review against requirements and deliverables")
        self.assertRegex(report["snapshot_at_utc"], r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")

    def test_missing_registry_issue_and_nonexistent_pr_issue_reference(self):
        report = self.validate(
            [registry_row("S1-DEV-02", 2, "PR #12", branch="task/test")],
            [],
            FakeGitHub(
                issues={},
                prs={12: pull(12, state="OPEN", draft=True, body="Closes #999", refs=(999,), merged=False)},
            ),
        )
        self.assertIn("registry_issue_missing", self.codes(report))
        self.assertIn("pr_issue_ref_missing", self.codes(report))
        self.assertIn("pr_issue_ref_unrelated", self.codes(report))
        self.assertIn("unmerged_closing_keyword", self.codes(report))

    def test_duplicate_task_ids_and_issue_numbers(self):
        report = self.validate(
            [registry_row("S1-DEV-03", 3), registry_row("S1-DEV-03", 3)],
            [],
            FakeGitHub(issues={3: issue(3)}),
        )
        self.assertIn("duplicate_task_id", self.codes(report))
        self.assertIn("duplicate_issue_number", self.codes(report))

    def test_task_maps_to_only_one_canonical_pr(self):
        report = self.validate(
            [registry_row("S1-DEV-03", 3, "#10; #11", "#10:main; #11:main", "task/test")],
            [],
            FakeGitHub(
                issues={3: issue(3)},
                prs={10: pull(10, body="Refs #3", refs=(3,)), 11: pull(11, body="Refs #3", refs=(3,))},
            ),
        )
        self.assertIn("multiple_task_prs", self.codes(report))

    def test_task_has_one_unique_canonical_branch(self):
        report = self.validate(
            [
                registry_row("S1-DEV-08", 8, branch="s1/shared; s1/second"),
                registry_row("S1-DEV-09", 9, branch="s1/shared"),
            ],
            [],
            FakeGitHub(issues={8: issue(8), 9: issue(9)}),
        )
        self.assertIn("multiple_task_branches", self.codes(report))
        self.assertIn("task_branch_reused", self.codes(report))

    def test_mapped_pr_head_must_match_and_record_the_canonical_branch(self):
        report = self.validate(
            [
                registry_row("S1-DEV-10", 10, "#22", "#22:main", "task/recorded"),
                registry_row("S1-DEV-11", 11, "#23", "#23:main"),
            ],
            [],
            FakeGitHub(
                issues={10: issue(10), 11: issue(11)},
                prs={
                    22: pull(22, head="task/actual", body="Refs #10", refs=(10,)),
                    23: pull(23, head="task/test", body="Refs #11", refs=(11,)),
                },
            ),
        )
        self.assertIn("task_branch_mismatch", self.codes(report))
        self.assertIn("task_branch_unrecorded", self.codes(report))

    def test_wrong_base_and_unmerged_closing_keyword(self):
        report = self.validate(
            [registry_row("S1-DEV-04", 4, "#14", "#14:sprint34/merge-pr", "task/test")],
            [],
            FakeGitHub(
                issues={4: issue(4), 40: issue(40)},
                prs={14: pull(14, base="main", state="OPEN", draft=True, body="Closes #40", refs=(40,), merged=False)},
            ),
        )
        self.assertIn("wrong_base_branch", self.codes(report))
        self.assertIn("pr_issue_ref_unrelated", self.codes(report))
        self.assertIn("unmerged_closing_keyword", self.codes(report))

    def test_closed_issue_without_merged_pr_is_a_warning(self):
        report = self.validate(
            [registry_row("S1-DEV-05", 5, "#15", branch="task/test")],
            [],
            FakeGitHub(
                issues={5: issue(5, "CLOSED")},
                prs={15: pull(15, state="CLOSED", body="Closes #5", refs=(5,), merged=False)},
            ),
        )
        finding = next(item for item in report["findings"] if item["code"] == "closed_issue_without_merged_pr")
        self.assertEqual(finding["severity"], "warning")
        self.assertEqual(report["summary"]["errors"], 0)
        self.assertIn("unmerged_closing_keyword", self.codes(report))

    def test_absent_pr_issue_references_and_missing_registry_pr(self):
        report = self.validate(
            [registry_row("S1-DEV-06", 6, "#16", branch="task/test"), registry_row("S1-DEV-07", 7, "#17")],
            [],
            FakeGitHub(
                issues={6: issue(6), 7: issue(7)},
                prs={16: pull(16, body="No linked issue", refs=())},
            ),
        )
        self.assertIn("pr_issue_refs_absent", self.codes(report))
        self.assertIn("registry_pr_missing", self.codes(report))

    def test_pr_reference_is_valid_when_number_resolves_to_another_pr(self):
        report = self.validate(
            [registry_row("S1-DEV-06", 6, "#16", "#16:main", "task/test")],
            [],
            FakeGitHub(
                issues={6: issue(6)},
                prs={
                    16: pull(16, body="Refs #6; related staging PR #20", refs=(6,)),
                    20: pull(20, body="Historical staging copy", refs=()),
                },
            ),
        )
        self.assertNotIn("pr_issue_ref_missing", self.codes(report))

    def test_supplemental_issue_numbers_are_not_mistaken_for_pr_numbers(self):
        without_pr = self.validate(
            [],
            [supplemental_row("SUPP-234", 234, "No PR is mapped for issue #234")],
            FakeGitHub(issues={234: issue(234)}),
        )
        self.assertEqual(without_pr["summary"]["mapped_pr_references"], 0)

        with_pr = self.validate(
            [],
            [supplemental_row("SUPP-234", 234, "PR #20 is in progress for issue #234", "#20:s4/dba-01", "task/test")],
            FakeGitHub(issues={234: issue(234)}, prs={20: pull(20, base="s4/dba-01", state="OPEN", body="Related to #234", refs=(234,), merged=False)}),
        )
        self.assertEqual(with_pr["summary"]["mapped_pr_references"], 1)
        self.assertNotIn("registry_pr_missing", self.codes(with_pr))

    def test_missing_expected_base_is_reported_without_assuming_main(self):
        report = self.validate(
            [registry_row("S1-DEV-08", 8, "#18", branch="task/test")],
            [],
            FakeGitHub(
                issues={8: issue(8)},
                prs={18: pull(18, base="sprint34/merge-pr", body="Related to #8", refs=(8,), merged=False)},
            ),
        )
        self.assertIn("pr_expected_base_unrecorded", self.codes(report))
        self.assertNotIn("wrong_base_branch", self.codes(report))

    def test_gh_calls_use_argument_arrays_and_auth_errors_do_not_echo_stderr(self):
        completed = subprocess.CompletedProcess(
            args=["gh"],
            returncode=1,
            stdout="",
            stderr="You are not logged in. token=DO_NOT_PRINT",
        )
        with patch("scripts.validate_issue_pr_traceability.subprocess.run", return_value=completed) as run:
            with self.assertRaises(GitHubUnavailable) as caught:
                GitHubCli(REPOSITORY).view_issue(1)
        command = run.call_args.args[0]
        self.assertIsInstance(command, list)
        self.assertEqual(command[:3], ["gh", "issue", "list"])
        self.assertNotIn("shell", run.call_args.kwargs)
        self.assertNotIn("DO_NOT_PRINT", str(caught.exception))
        self.assertIn("authentication", str(caught.exception))

    def test_github_inventory_is_loaded_once_for_many_registry_lookups(self):
        issue_data = issue(1)
        pr_data = pull(10, body="Refs #1", refs=(1,))
        issue_result = subprocess.CompletedProcess(
            args=["gh", "issue", "list"], returncode=0, stdout=json.dumps([issue_data]), stderr=""
        )
        pr_result = subprocess.CompletedProcess(
            args=["gh", "pr", "list"], returncode=0, stdout=json.dumps([pr_data]), stderr=""
        )
        with patch(
            "scripts.validate_issue_pr_traceability.subprocess.run",
            side_effect=[issue_result, pr_result],
        ) as run:
            github = GitHubCli(REPOSITORY)
            self.assertEqual(github.view_issue(1), issue_data)
            self.assertEqual(github.view_pr(10), pr_data)
            self.assertEqual(github.view_issue(1), issue_data)

        self.assertEqual(run.call_count, 2)
        self.assertEqual(run.call_args_list[0].args[0][:3], ["gh", "issue", "list"])
        self.assertEqual(run.call_args_list[1].args[0][:3], ["gh", "pr", "list"])
        self.assertTrue(all(isinstance(call.args[0], list) for call in run.call_args_list))
        self.assertTrue(all("shell" not in call.kwargs for call in run.call_args_list))


if __name__ == "__main__":
    unittest.main()
