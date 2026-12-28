"""Fail if a source, component or test file is longer than the project limits.

Limits come from AGENTS.md "Code standards" rule 6. Run from anywhere:
``python3 scripts/check_file_length.py [paths...]`` (default: the whole repository).
"""

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE_MAX = 300
TEST_MAX = 400
COMPONENT_MAX = 200
COMPONENT_SUFFIX = ".tsx"
CHECKED_SUFFIXES = (".py", ".ts", ".tsx", ".css")
TEST_DIRS = frozenset({"tests", "e2e"})
TEST_SUFFIXES = (".test.ts", ".test.tsx")
# Generated API files, matched by their place in the frontend, not by name alone.
GENERATED = frozenset({("src", "api", "schema.d.ts"), ("src", "api", "generated.ts")})
SKIPPED_DIRS = frozenset(
    {
        "node_modules",
        ".venv",
        ".git",
        "dist",
        "build",
        "__pycache__",
        ".superpowers",
        ".claude",
        "private",
        "playwright-report",
        "test-results",
    }
)
# Migrations are frozen history: never edited after release, so splitting them buys nothing.
MIGRATION_PARTS = ("migrations", "versions")


def limit_for(path: Path) -> int | None:
    """Return the line limit for a file, or None when it is not checked.

    Args:
        path: File path.

    Returns:
        The maximum number of lines, or None.
    """
    parts = path.parts
    if not path.name.endswith(CHECKED_SUFFIXES) or tuple(parts[-3:]) in GENERATED:
        return None
    for index in range(len(parts) - 1):
        if parts[index : index + 2] == MIGRATION_PARTS:
            return None
    if TEST_DIRS.intersection(parts) or path.name.endswith(TEST_SUFFIXES):
        return TEST_MAX
    if path.suffix == COMPONENT_SUFFIX:
        return COMPONENT_MAX
    return SOURCE_MAX


def files_under(root: Path) -> list[Path]:
    """List every file below a folder, skipping dependency and build folders.

    Args:
        root: Folder or single file.

    Returns:
        Sorted file paths.
    """
    if root.is_file():
        return [root]
    found: list[Path] = []
    for folder, dirs, names in os.walk(root):
        dirs[:] = [name for name in dirs if name not in SKIPPED_DIRS]
        found.extend(Path(folder) / name for name in names)
    return sorted(found)


def main(argv: list[str] | None = None) -> int:
    """Print every file over its limit.

    Args:
        argv: Paths to check; the repository root when empty.

    Returns:
        1 if any file is too long, else 0.
    """
    roots = [Path(arg) for arg in (argv if argv is not None else sys.argv[1:])] or [ROOT]
    failed = False
    for root in roots:
        for path in files_under(root):
            limit = limit_for(path.relative_to(root) if path != root else Path(path.name))
            if limit is None:
                continue
            with path.open(encoding="utf-8") as handle:
                count = sum(1 for _ in handle)
            if count > limit:
                print(f"{path}: {count} lines (limit {limit})")
                failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
