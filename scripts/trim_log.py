"""Print the part of a failed check's log that explains the failure, not the whole log.

``scripts/check_all.sh`` calls this when a step fails in a local run. A failing step used to
print its entire log: color codes, pytest progress dots, every passing Vitest file. An agent
reads all of it as context, so one failure could cost thousands of tokens before the line that
says what broke. This keeps the log readable and bounded:

- color and cursor codes are removed;
- pytest progress and xdist start-up lines (``....F....  [ 18%]``) are dropped, the failure
  summary stays;
- passing Vitest file lines (``✓ tests/a.test.tsx (3 tests)``) are dropped;
- pytest summary lines that fail with the same error collapse into one line with a count, so
  one broken helper that fails 100 tests reads as one cause;
- a log still longer than ``MAX_LINES`` keeps its head and tail, where runners print the
  first error and the summary, and says how many lines were cut and where the full log is.

Usage:
    python3 scripts/trim_log.py <log> [<path of the full copy, named in the cut marker>]

CI does not call this: it streams every step's full output (``CI=true``).
"""

import re
import sys
from pathlib import Path

# Long enough for a full pytest or Vitest failure report, short enough to read in one screen.
MAX_LINES = 150
# The head shows the first error; the tail shows each runner's own failure summary.
HEAD_LINES = 40
ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")
PYTEST_PROGRESS = re.compile(r"^[.FEsxX]+\s*(\[\s*\d+%\])?$")
XDIST_START = re.compile(
    r"^(bringing up nodes\.\.\.|created: \d+/\d+ workers|\d+ workers \[\d+ items\])$"
)
SUMMARY_FAILURE = re.compile(r"^(FAILED|ERROR) (\S+) - (.+)$")
# Fewer failures with one error than this stay listed one per line.
COLLAPSE_MIN = 4
# Test ids named on a collapsed line, so the reader knows where to start.
EXAMPLES = 2
VITEST_PASSED_FILE = re.compile(r"^\s*✓ \S+ \(\d+ tests?\)")
USAGE = 2


def clean(lines: list[str]) -> list[str]:
    """Remove color codes and the lines that only report progress or a pass.

    Args:
        lines: Raw log lines.

    Returns:
        The lines worth reading, in order.
    """
    kept: list[str] = []
    for line in lines:
        plain = ANSI.sub("", line).rstrip()
        if any(p.match(plain) for p in (PYTEST_PROGRESS, XDIST_START, VITEST_PASSED_FILE)):
            continue
        kept.append(plain)
    return kept


def collapse_failures(lines: list[str]) -> list[str]:
    """Replace pytest summary lines that share one error with a single counted line.

    Args:
        lines: Cleaned log lines.

    Returns:
        The lines, each repeated error listed once where its first failure was.
    """
    by_error: dict[str, list[str]] = {}
    for line in lines:
        match = SUMMARY_FAILURE.match(line)
        if match:
            by_error.setdefault(match.group(3), []).append(match.group(2))
    out: list[str] = []
    for line in lines:
        match = SUMMARY_FAILURE.match(line)
        tests = by_error.get(match.group(3), []) if match else []
        if len(tests) < COLLAPSE_MIN:
            out.append(line)
        elif match and tests[0] == match.group(2):
            examples = ", ".join(tests[:EXAMPLES])
            out.append(f"{match.group(1)} x{len(tests)} - {match.group(3)} (e.g. {examples})")
    return out


def bound(lines: list[str], full_log: str) -> list[str]:
    """Keep the head and tail of a log longer than ``MAX_LINES``.

    Args:
        lines: Cleaned log lines.
        full_log: Where the untrimmed log is kept, named in the cut marker.

    Returns:
        At most ``MAX_LINES`` lines plus one marker line.
    """
    if len(lines) <= MAX_LINES:
        return lines
    tail = MAX_LINES - HEAD_LINES
    cut = len(lines) - MAX_LINES
    where = f", full log: {full_log}" if full_log else ""
    marker = f"... {cut} lines cut{where}"
    return [*lines[:HEAD_LINES], marker, *lines[-tail:]]


def main(argv: list[str]) -> int:
    """Print the trimmed log named on the command line.

    Args:
        argv: The log path, then optionally the path of its full copy.

    Returns:
        0, or 2 on a usage error.
    """
    if not 1 <= len(argv) <= USAGE:
        print(__doc__, file=sys.stderr)
        return USAGE
    text = Path(argv[0]).read_text(encoding="utf-8", errors="replace")
    full_log = argv[1] if len(argv) == USAGE else ""
    print("\n".join(bound(collapse_failures(clean(text.splitlines())), full_log)))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
