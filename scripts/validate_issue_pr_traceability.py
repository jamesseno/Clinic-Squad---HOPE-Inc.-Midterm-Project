#!/usr/bin/env python3
"""Read-only cross-check of the sprint task registries against GitHub."""

from __future__ import annotations

import argparse
import csv
import json
import re
import subprocess
import sys
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Protocol


DEFAULT_REPOSITORY = "jamesseno/Clinic-Squad---HOPE-Inc.-Midterm-Project"
ISSUE_FIELDS = "number,title,state,closedAt,url"
PR_FIELDS = "number,title,state,isDraft,baseRefName,headRefName,body,closingIssuesReferences,mergedAt,url"
PR_NUMBER_EXPLICIT_RE = re.compile(
    r"(?:/pull/(\d+)|\b(?:PR|pull request)\s*#?\s*(\d+))",
    re.IGNORECASE,
)
BARE_PR_NUMBER_RE = re.compile(r"(?<![A-Za-z0-9])#(\d+)")
PR_BASE_RE = re.compile(r"#(\d+):([^;\s]+)")
ISSUE_REF_RE = re.compile(
    r"https?://github\.com/[^/\s)]+/[^/\s)]+/issues/(\d+)|(?<![A-Za-z0-9])#(\d+)",
    re.IGNORECASE,
)
CLOSING_KEYWORD_RE = re.compile(
    r"\b(?:close(?:s|d)?|fix(?:es|ed)?|resolve(?:s|d)?)\s+(?:[\w.-]+/[\w.-]+)?#\d+\b",
    re.IGNORECASE,
)


class RegistryError(Exception):
    """The registry files are missing required data or cannot be read."""


class GitHubUnavailable(Exception):
    """The GitHub CLI could not provide trustworthy read-only data."""


class GitHubEntityNotFound(Exception):
    """A referenced issue or pull request does not exist in this repository."""


@dataclass(frozen=True)
class RegistryRecord:
    source: str
    row_number: int
    record_id: str
    issue_number: int | None
    pr_numbers: tuple[int, ...]
    expected_bases: tuple[tuple[int, str], ...]
    task_branches: tuple[str, ...]


class GitHubReader(Protocol):
    def view_issue(self, number: int) -> dict[str, Any]: ...

    def view_pr(self, number: int) -> dict[str, Any]: ...


def _parse_positive_int(value: str, field: str, source: str, row_number: int) -> int:
    text = value.strip()
    if not text.isdigit() or int(text) < 1:
        raise RegistryError(f"{source} row {row_number} has an invalid {field} value.")
    return int(text)


def _parse_pr_numbers(value: str, *, allow_bare_number: bool) -> tuple[int, ...]:
    numbers: set[int] = set()
    for match in PR_NUMBER_EXPLICIT_RE.finditer(value):
        number = next((group for group in match.groups() if group is not None), None)
        if number is not None:
            numbers.add(int(number))
    if allow_bare_number:
        numbers.update(int(match.group(1)) for match in BARE_PR_NUMBER_RE.finditer(value))
    return tuple(sorted(numbers))


def _parse_pr_bases(value: str) -> tuple[tuple[int, str], ...]:
    return tuple(sorted(
        (int(number), branch.split("@", 1)[0])
        for number, branch in PR_BASE_RE.findall(value)
    ))


def _parse_task_branches(value: str) -> tuple[str, ...]:
    """Read canonical branch slugs, ignoring explanatory text after a slug."""
    branches = set()
    for entry in value.split(";"):
        text = entry.strip()
        if not text or text.lower() in {"none", "none recorded", "not recorded"}:
            continue
        branches.add(text.split()[0])
    return tuple(sorted(branches))


def _read_csv(
    path: Path,
    *,
    source: str,
    id_field: str,
    pr_fields: tuple[str, ...],
    base_field: str,
    branch_field: str,
) -> list[RegistryRecord]:
    try:
        stream = path.open("r", encoding="utf-8-sig", newline="")
    except OSError as error:
        raise RegistryError(f"Cannot read {source} CSV at {path}.") from error

    with stream:
        reader = csv.DictReader(stream)
        if reader.fieldnames is None:
            raise RegistryError(f"{source} CSV has no header row.")
        required = {id_field, "issue_number", base_field, branch_field, *pr_fields}
        missing = sorted(required.difference(reader.fieldnames))
        if missing:
            raise RegistryError(f"{source} CSV is missing required columns: {', '.join(missing)}.")

        records: list[RegistryRecord] = []
        for row_number, row in enumerate(reader, start=2):
            record_id = (row.get(id_field) or "").strip()
            if not record_id:
                raise RegistryError(f"{source} row {row_number} has an empty {id_field}.")
            issue_number = _parse_positive_int(row.get("issue_number") or "", "issue_number", source, row_number)
            pr_numbers = tuple(sorted({
                number
                for field in pr_fields
                for number in _parse_pr_numbers(
                    row.get(field) or "",
                    allow_bare_number=field == "task_specific_prs",
                )
            }))
            expected_bases = _parse_pr_bases(row.get(base_field) or "")
            task_branches = _parse_task_branches(row.get(branch_field) or "")
            records.append(RegistryRecord(source, row_number, record_id, issue_number, pr_numbers, expected_bases, task_branches))
    return records


def read_registries(registry_path: Path, supplemental_path: Path) -> list[RegistryRecord]:
    """Read both source CSVs without modifying either file."""
    original = _read_csv(
        registry_path,
        source="registry",
        id_field="task_code",
        pr_fields=("task_specific_prs",),
        base_field="candidate_pr_bases",
        branch_field="task_branch",
    )
    supplemental = _read_csv(
        supplemental_path,
        source="supplemental",
        id_field="supplemental_id",
        pr_fields=("commit_pr_status",),
        base_field="expected_pr_bases",
        branch_field="branch",
    )
    return original + supplemental


class GitHubCli:
    """Fetch one read-only issue and PR inventory from GitHub CLI."""

    def __init__(self, repository: str, timeout_seconds: int = 30):
        self.repository = repository
        self.timeout_seconds = timeout_seconds
        self._issues: dict[int, dict[str, Any]] | None = None
        self._prs: dict[int, dict[str, Any]] | None = None

    def _list(self, kind: str, fields: str) -> dict[int, dict[str, Any]]:
        # The project is well below this cap; paginate if its issue or PR inventory grows.
        command = [
            "gh", kind, "list", "--repo", self.repository, "--state", "all",
            "--limit", "300", "--json", fields,
        ]
        try:
            result = subprocess.run(
                command,
                check=False,
                capture_output=True,
                text=True,
                timeout=self.timeout_seconds,
            )
        except FileNotFoundError as error:
            raise GitHubUnavailable("GitHub CLI `gh` is not installed or is unavailable.") from error
        except subprocess.TimeoutExpired as error:
            raise GitHubUnavailable(f"GitHub read timed out while listing {kind}s.") from error

        if result.returncode != 0:
            raise GitHubUnavailable(
                f"`gh {kind} list` failed (exit {result.returncode}); "
                "check GitHub authentication, repository access, and network availability."
            )

        try:
            data = json.loads(result.stdout)
        except json.JSONDecodeError as error:
            raise GitHubUnavailable(f"`gh {kind} list` returned invalid JSON.") from error
        if not isinstance(data, list):
            raise GitHubUnavailable(f"`gh {kind} list` returned an invalid inventory.")
        records: dict[int, dict[str, Any]] = {}
        for item in data:
            if not isinstance(item, dict) or not isinstance(item.get("number"), int):
                raise GitHubUnavailable(f"`gh {kind} list` returned incomplete inventory data.")
            records[item["number"]] = item
        return records

    def _load(self) -> None:
        if self._issues is not None and self._prs is not None:
            return
        issues = self._list("issue", ISSUE_FIELDS)
        prs = self._list("pr", PR_FIELDS)
        self._issues = issues
        self._prs = prs

    def view_issue(self, number: int) -> dict[str, Any]:
        self._load()
        assert self._issues is not None
        issue = self._issues.get(number)
        if issue is None:
            raise GitHubEntityNotFound(f"Issue #{number} does not exist.")
        return issue

    def view_pr(self, number: int) -> dict[str, Any]:
        self._load()
        assert self._prs is not None
        pr = self._prs.get(number)
        if pr is None:
            raise GitHubEntityNotFound(f"Pull request #{number} does not exist.")
        return pr


def _issue_refs(pr: dict[str, Any]) -> set[int]:
    refs: set[int] = set()
    for text in (str(pr.get("title") or ""), str(pr.get("body") or "")):
        for match in ISSUE_REF_RE.finditer(text):
            number = next((group for group in match.groups() if group is not None), None)
            if number is not None:
                refs.add(int(number))
    closing_refs = pr.get("closingIssuesReferences") or []
    if isinstance(closing_refs, list):
        for issue in closing_refs:
            if isinstance(issue, dict):
                try:
                    refs.add(int(issue["number"]))
                except (KeyError, TypeError, ValueError):
                    continue
    return refs


def _closing_keyword_present(pr: dict[str, Any]) -> bool:
    return any(
        CLOSING_KEYWORD_RE.search(str(pr.get(field) or ""))
        for field in ("title", "body")
    )


def _finding(
    severity: str,
    code: str,
    message: str,
    *,
    record: RegistryRecord | None = None,
    issue_number: int | None = None,
    pr_number: int | None = None,
    details: dict[str, Any] | None = None,
) -> dict[str, Any]:
    item: dict[str, Any] = {"severity": severity, "code": code, "message": message}
    if record is not None:
        item.update({"source": record.source, "record_id": record.record_id, "row": record.row_number})
    if issue_number is not None:
        item["issue_number"] = issue_number
    if pr_number is not None:
        item["pr_number"] = pr_number
    if details:
        item["details"] = details
    return item


def analyze(
    records: list[RegistryRecord],
    github: GitHubReader,
    *,
    repository: str,
) -> dict[str, Any]:
    findings: list[dict[str, Any]] = []
    issues: dict[int, dict[str, Any] | None] = {}
    prs: dict[int, dict[str, Any] | None] = {}

    def issue(number: int) -> dict[str, Any] | None:
        if number not in issues:
            try:
                issues[number] = github.view_issue(number)
            except GitHubEntityNotFound:
                issues[number] = None
        return issues[number]

    def pr(number: int) -> dict[str, Any] | None:
        if number not in prs:
            try:
                prs[number] = github.view_pr(number)
            except GitHubEntityNotFound:
                prs[number] = None
        return prs[number]

    by_id: dict[str, list[RegistryRecord]] = {}
    by_issue: dict[int, list[RegistryRecord]] = {}
    for record in records:
        by_id.setdefault(record.record_id, []).append(record)
        if record.issue_number is not None:
            by_issue.setdefault(record.issue_number, []).append(record)

    for task_id, duplicates in by_id.items():
        if len(duplicates) > 1:
            findings.append(_finding(
                "error", "duplicate_task_id", f"Task identifier {task_id} appears more than once.",
                record=duplicates[0], details={"rows": [row.row_number for row in duplicates]},
            ))
    for number, duplicates in by_issue.items():
        if len(duplicates) > 1:
            findings.append(_finding(
                "error", "duplicate_issue_number", f"Issue #{number} is mapped to multiple registry rows.",
                record=duplicates[0], issue_number=number,
                details={"records": [row.record_id for row in duplicates]},
            ))

    by_branch: dict[str, list[RegistryRecord]] = {}
    for record in records:
        if len(record.task_branches) > 1:
            findings.append(_finding(
                "error", "multiple_task_branches",
                f"Task {record.record_id} maps to multiple canonical branches.",
                record=record, issue_number=record.issue_number,
                details={"branches": list(record.task_branches)},
            ))
        for branch in record.task_branches:
            by_branch.setdefault(branch, []).append(record)
    for branch, mapped_records in by_branch.items():
        if len(mapped_records) > 1:
            findings.append(_finding(
                "error", "task_branch_reused",
                f"Canonical branch {branch} is mapped to multiple tasks.",
                record=mapped_records[0], issue_number=mapped_records[0].issue_number,
                details={"records": [row.record_id for row in mapped_records]},
            ))

    for record in records:
        if len(record.pr_numbers) > 1:
            findings.append(_finding(
                "error", "multiple_task_prs",
                f"Task {record.record_id} maps to multiple task-specific pull requests.",
                record=record, issue_number=record.issue_number,
                details={"pull_requests": list(record.pr_numbers)},
            ))

    for number, mapped_records in by_issue.items():
        if issue(number) is None:
            for record in mapped_records:
                findings.append(_finding(
                    "error", "registry_issue_missing", f"Registry issue #{number} was not found in GitHub.",
                    record=record, issue_number=number,
                ))

    prs_by_record: dict[tuple[str, int], dict[str, Any]] = {}
    for record in records:
        for number in record.pr_numbers:
            data = pr(number)
            if data is None:
                findings.append(_finding(
                    "error", "registry_pr_missing", f"Mapped PR #{number} was not found in GitHub.",
                    record=record, issue_number=record.issue_number, pr_number=number,
                ))
                continue

            prs_by_record[(record.source, record.row_number)] = data
            expected_base = dict(record.expected_bases).get(number)
            base = data.get("baseRefName")
            head = data.get("headRefName")
            if not record.task_branches:
                findings.append(_finding(
                    "error", "task_branch_unrecorded",
                    f"PR #{number} has no canonical task branch recorded.",
                    record=record, issue_number=record.issue_number, pr_number=number,
                    details={"github_head_branch": head},
                ))
            elif len(record.task_branches) == 1 and head != record.task_branches[0]:
                findings.append(_finding(
                    "error", "task_branch_mismatch",
                    f"PR #{number} head branch does not match the task's canonical branch.",
                    record=record, issue_number=record.issue_number, pr_number=number,
                    details={"registry_branch": record.task_branches[0], "github_head_branch": head},
                ))
            if expected_base is None:
                findings.append(_finding(
                    "warning", "pr_expected_base_unrecorded",
                    f"PR #{number} has no expected base recorded in the registry.",
                    record=record, issue_number=record.issue_number, pr_number=number,
                ))
            elif base != expected_base:
                findings.append(_finding(
                    "error", "wrong_base_branch",
                    f"PR #{number} targets {base or 'an unknown branch'}, expected {expected_base}.",
                    record=record, issue_number=record.issue_number, pr_number=number,
                ))

            refs = _issue_refs(data)
            if not refs:
                findings.append(_finding(
                    "warning", "pr_issue_refs_absent", f"PR #{number} has no detectable issue references.",
                    record=record, issue_number=record.issue_number, pr_number=number,
                ))
            elif record.issue_number is not None and record.issue_number not in refs:
                findings.append(_finding(
                    "error", "pr_issue_ref_unrelated",
                    f"PR #{number} does not reference its mapped issue #{record.issue_number}.",
                    record=record, issue_number=record.issue_number, pr_number=number,
                    details={"referenced_issues": sorted(refs)},
                ))

            for ref_number in sorted(refs):
                if issue(ref_number) is None and pr(ref_number) is None:
                    findings.append(_finding(
                        "error", "pr_issue_ref_missing", f"PR #{number} references missing issue #{ref_number}.",
                        record=record, issue_number=ref_number, pr_number=number,
                    ))

            state = str(data.get("state") or "").upper()
            merged = state == "MERGED" or bool(data.get("mergedAt"))
            if (bool(data.get("isDraft")) or not merged) and _closing_keyword_present(data):
                findings.append(_finding(
                    "warning", "unmerged_closing_keyword",
                    f"Unmerged PR #{number} contains a GitHub closing keyword.",
                    record=record, issue_number=record.issue_number, pr_number=number,
                ))

    for number, mapped_records in by_issue.items():
        data = issue(number)
        if data is None or str(data.get("state") or "").upper() != "CLOSED":
            continue
        has_merged_pr = any(
            str(pr_data.get("state") or "").upper() == "MERGED" or bool(pr_data.get("mergedAt"))
            for record in mapped_records
            for pr_data in [prs_by_record.get((record.source, record.row_number))]
            if pr_data is not None
        )
        if not has_merged_pr:
            findings.append(_finding(
                "warning", "closed_issue_without_merged_pr",
                f"Issue #{number} is closed but the registry has no mapped merged PR; closure alone does not prove failure.",
                record=mapped_records[0], issue_number=number,
                details={"records": [row.record_id for row in mapped_records]},
            ))

    findings.sort(key=lambda item: (
        0 if item["severity"] == "error" else 1,
        item.get("issue_number", 0),
        item.get("pr_number", 0),
        item.get("record_id", ""),
        item["code"],
    ))

    registry_issue_numbers = set(by_issue)
    issue_states: dict[str, int] = {}
    for number in registry_issue_numbers:
        data = issues.get(number)
        state = "MISSING" if data is None else str(data.get("state") or "UNKNOWN").upper()
        issue_states[state] = issue_states.get(state, 0) + 1
    pr_states: dict[str, int] = {}
    for data in prs.values():
        state = "MISSING" if data is None else str(data.get("state") or "UNKNOWN").upper()
        pr_states[state] = pr_states.get(state, 0) + 1

    error_count = sum(item["severity"] == "error" for item in findings)
    warning_count = sum(item["severity"] == "warning" for item in findings)
    return {
        "repository": repository,
        "snapshot_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "summary": {
            "status": "errors" if error_count else "warnings" if warning_count else "clean",
            "registry_rows": len(records),
            "unique_task_ids": len(by_id),
            "unique_registry_issues": len(registry_issue_numbers),
            "registry_issue_states": dict(sorted(issue_states.items())),
            "mapped_pr_references": sum(len(record.pr_numbers) for record in records),
            "unique_mapped_prs": len(prs),
            "mapped_pr_states": dict(sorted(pr_states.items())),
            "issues_checked_including_pr_refs": len(issues),
            "errors": error_count,
            "warnings": warning_count,
            "semantic_acceptance": "not evaluated; review against requirements and deliverables",
        },
        "findings": findings,
    }


def main(argv: list[str] | None = None) -> int:
    repository_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repository", default=DEFAULT_REPOSITORY)
    parser.add_argument("--registry", type=Path, default=repository_root / "docs/tracking/sprint-task-registry.csv")
    parser.add_argument("--supplemental", type=Path, default=repository_root / "docs/tracking/supplemental-issues.csv")
    args = parser.parse_args(argv)

    try:
        records = read_registries(args.registry, args.supplemental)
        report = analyze(records, GitHubCli(args.repository), repository=args.repository)
    except (RegistryError, GitHubUnavailable) as error:
        print(json.dumps({
            "repository": args.repository,
            "error": str(error),
            "summary": {"status": "unavailable"},
            "findings": [],
        }, indent=2, sort_keys=True))
        return 2

    print(json.dumps(report, indent=2, sort_keys=True))
    return 1 if report["summary"]["errors"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
