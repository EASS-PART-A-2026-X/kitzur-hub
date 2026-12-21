"""Check what local hooks can skip: commit messages, the PR title and body, and gate changes.

CI (``.github/workflows/pr.yml``) sets ``PR_TITLE``, ``PR_BODY``, ``PR_BASE`` and ``PR_LABELS`` (a
JSON list). Without them (a local run) only the branch's commit messages are checked. With
``--message-file`` it checks one commit message, as the ``commit-msg`` hook does.

Exit code 1 lists every problem; 0 means clean.
"""

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

from gates import AGENTS, GUARDED_FILES, guarded_text, text_problems

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_BASE = "main"
# A stacked PR's base is another stage branch, but it lands on main, so it takes main's prefix.
TITLE_PREFIXES = {"main": "[MAIN] - ", "staging": "[STAGING] - "}
# The label the owner adds after reviewing a gate change (AGENTS.md hard rule 10).
GATE_LABEL = "owner-approved-gates"


def git(*args: str) -> str:
    """Run one git command in the repo.

    Args:
        args: The git arguments.

    Returns:
        Its standard output.
    """
    return subprocess.run(
        ["git", *args], cwd=ROOT, capture_output=True, text=True, check=True
    ).stdout


def commit_problems(base: str) -> list[str]:
    """Scan every commit message after a base commit.

    Args:
        base: The merge base with the target branch.

    Returns:
        One line per problem.
    """
    problems = []
    for sha in git("rev-list", f"{base}..HEAD").split():
        problems += text_problems(f"commit {sha[:8]}", git("log", "-1", "--format=%B", sha))
    return problems


def title_problems(title: str, base_branch: str) -> list[str]:
    """Check the PR title prefix for its base branch.

    Args:
        title: The PR title.
        base_branch: The branch the PR targets.

    Returns:
        One line per problem.
    """
    prefix = TITLE_PREFIXES.get(base_branch, TITLE_PREFIXES[DEFAULT_BASE])
    if title.startswith(prefix) and not title[len(prefix) :].startswith(prefix):
        return []
    return [f"PR title: start it with `{prefix}` once (base `{base_branch}`)."]


def changed_gates(base: str) -> list[str]:
    """List gate files changed since the base, plus AGENTS.md when its standards changed.

    Args:
        base: The merge base with the target branch.

    Returns:
        Repo-relative paths.
    """
    names = git("diff", "--name-only", base, "HEAD").splitlines()
    gates = [name for name in names if GUARDED_FILES.search(name)]
    if AGENTS in names:
        before = git("show", f"{base}:{AGENTS}")
        if guarded_text(before) != guarded_text(git("show", f"HEAD:{AGENTS}")):
            gates.append(AGENTS)
    return gates


def pr_problems(base: str, base_branch: str) -> list[str]:
    """Check the PR title, body and gate label that CI passes in the environment.

    Args:
        base: The merge base with the target branch.
        base_branch: The branch the PR targets.

    Returns:
        One line per problem; empty outside a PR run.
    """
    title = os.environ.get("PR_TITLE")
    if title is None:
        return []
    problems = title_problems(title, base_branch)
    problems += text_problems("PR title", title)
    problems += text_problems("PR body", os.environ.get("PR_BODY", ""))
    labels = json.loads(os.environ.get("PR_LABELS") or "[]")
    gates = [] if GATE_LABEL in labels else changed_gates(base)
    if gates:
        problems.append(
            f"Gate files changed ({', '.join(gates)}): the owner reviews them and adds the "
            f"`{GATE_LABEL}` label (AGENTS.md hard rule 10)."
        )
    return problems


def main() -> int:
    """Run the checks for this context and print every problem.

    Returns:
        1 when anything failed, else 0.
    """
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--message-file", type=Path, help="check one commit message file")
    args = parser.parse_args()
    if args.message_file:
        problems = text_problems("commit message", args.message_file.read_text(encoding="utf-8"))
    else:
        base_branch = os.environ.get("PR_BASE") or DEFAULT_BASE
        base = git("merge-base", f"origin/{base_branch}", "HEAD").strip()
        problems = commit_problems(base) + pr_problems(base, base_branch)
    for problem in problems:
        print(problem, file=sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
