"""Fail when a lint suppression has no reason, or when suppressions grow past the budget.

Covers ``# noqa``, ``# type: ignore``, ``# pyright: ignore``, ``# standards: allow``,
``biome-ignore`` and ``@ts-expect-error`` / ``@ts-ignore`` / ``@ts-nocheck`` in tracked files.

- Every suppression names its rule and gives a reason of at least ``MIN_REASON_WORDS`` words:
  ``# noqa: TID251 - SQLAlchemy calls this with raw JSON`` or
  ``// biome-ignore lint/x/y: only reset when the dialog opens``.
- The total may not exceed ``BUDGET``. Raising ``BUDGET`` relaxes a standard, so it needs the
  owner's approval in the PR (AGENTS.md hard rule 10).

Run: ``python3 scripts/check_suppressions.py``.
"""

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# Current count. Lower it when a suppression is removed; raise it only with owner approval. R5:
# the owner approved the two `as T` casts at the API trust boundary and the contracts opt-out.
BUDGET = 10
MIN_REASON_WORDS = 3
SCANNED_SUFFIXES = (".py", ".ts", ".tsx", ".js", ".mjs", ".css")
# These files quote the markers on purpose.
SELF = frozenset(
    {
        "scripts/check_suppressions.py",
        "scripts/tests/test_check_suppressions.py",
        "scripts/check_python_standards.py",
        "scripts/tests/test_check_python_standards.py",
    }
)
# One pattern per marker. Group "rule" is the rule list, group "reason" the free text after it.
PATTERNS = (
    re.compile(r"#\s*noqa(?::\s*(?P<rule>[A-Z]+[0-9]+(?:[, ]+[A-Z]+[0-9]+)*))?(?P<reason>.*)"),
    re.compile(r"#\s*(?:type|pyright):\s*ignore(?P<rule>\[[^\]]*\])?(?P<reason>.*)"),
    re.compile(r"#\s*standards: allow (?P<rule>[a-z-]+)(?P<reason>.*)"),
    re.compile(r"biome-ignore(?:-all|-start|-end)?\s+(?P<rule>\S+?)(?::(?P<reason>.*))?$"),
    re.compile(r"@ts-(?:expect-error|ignore|nocheck)(?P<rule>)(?P<reason>.*)"),
)
REASON_PREFIX = re.compile(r"^[\s:\-]*")


def tracked_files() -> list[str]:
    """List tracked and untracked (not ignored) files, relative to the repository root.

    Returns:
        Relative paths.
    """
    out = subprocess.run(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard"],
        capture_output=True,
        text=True,
        check=True,
        cwd=ROOT,
    ).stdout
    return [line for line in out.splitlines() if line.endswith(SCANNED_SUFFIXES)]


def problems_in_line(line: str) -> tuple[bool, str | None]:
    """Find a suppression in one line and judge it.

    Args:
        line: Source line.

    Returns:
        (whether the line holds a suppression, the problem with it or None).
    """
    for pattern in PATTERNS:
        match = pattern.search(line)
        if match is None:
            continue
        if pattern is PATTERNS[0] and not match.group("rule"):
            return True, "blanket noqa: name the rule"
        reason = REASON_PREFIX.sub("", match.group("reason") or "").strip().rstrip("*/").strip()
        if len(reason.split()) < MIN_REASON_WORDS:
            return True, f"give a reason of at least {MIN_REASON_WORDS} words"
        return True, None
    return False, None


def main(paths: list[str] | None = None) -> int:
    """Print bad suppressions and the budget result.

    Args:
        paths: Relative paths to scan; every tracked file when None.

    Returns:
        1 on any problem, else 0.
    """
    count = 0
    failed = False
    for rel in paths if paths is not None else tracked_files():
        if rel in SELF:
            continue
        path = ROOT / rel
        if not path.is_file():
            continue
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
            found, problem = problems_in_line(line)
            count += found
            if problem:
                print(f"{rel}:{number}: {problem}")
                failed = True
    if count > BUDGET:
        print(
            f"{count} suppressions, budget {BUDGET}: remove one, or ask the owner to raise BUDGET"
        )
        failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
