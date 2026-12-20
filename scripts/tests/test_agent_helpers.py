"""Tests for the agent helpers: scripts/outline.py, scripts/trim_log.py and scripts/test.sh."""

import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import outline
import trim_log

ROOT = Path(__file__).resolve().parents[2]
TEST_SH = ROOT / "scripts" / "test.sh"
QUEUE = "backend/app/queue"
QUEUE_FILE = "backend/app/queue/enqueue.py"
# A function of the queue module, so the outline must give its line range.
QUEUE_FUNCTION = "def enqueue("
IGNORED = "frontend/openapi.json"
TS_FILE = "frontend/src/api/client.ts"
TS_FUNCTION = "function request"
USAGE_EXIT = 2
FAILED_EXIT = 1


def test_outline_folder_lists_files_with_their_first_doc_line() -> None:
    """A folder prints one line per tracked file, with its line count and summary."""
    lines = outline.outline_folder(QUEUE)
    entry = next(line for line in lines if line.startswith(QUEUE_FILE))
    assert entry.startswith(f"{QUEUE_FILE} (")
    assert ": " in entry


def test_outline_folder_skips_what_code_search_skips() -> None:
    """Files that .ignore keeps out of search stay out of the outline too."""
    assert outline.is_ignored(IGNORED, outline.ignored_patterns())
    assert not any(line.startswith(IGNORED) for line in outline.outline_folder("frontend"))


def test_outline_file_gives_line_ranges() -> None:
    """Python and TypeScript symbols come with a start-end range that holds them."""
    for rel, name in ((QUEUE_FILE, QUEUE_FUNCTION), (TS_FILE, TS_FUNCTION)):
        lines = outline.outline_file(ROOT / rel)
        entry = next(line for line in lines if name in line)
        start, _, end = entry.split()[0].partition("-")
        source = (ROOT / rel).read_text(encoding="utf-8").splitlines()
        assert name.split("(")[0].split()[-1] in source[int(start) - 1]
        assert int(end or start) <= len(source)


def test_trim_log_drops_progress_and_bounds_length() -> None:
    """Progress dots and color codes go; a long log keeps its head, a marker and its tail."""
    raw = ["\x1b[31mFAILED\x1b[0m x", "....F....  [ 18%]", "bringing up nodes..."]
    assert trim_log.clean(raw) == ["FAILED x"]
    long = [f"line {n}" for n in range(trim_log.MAX_LINES * 2)]
    kept = trim_log.bound(long, "full.log")
    assert len(kept) == trim_log.MAX_LINES + 1
    assert kept[0] == long[0] and kept[-1] == long[-1]
    assert "full.log" in kept[trim_log.HEAD_LINES]


def test_test_sh_rejects_paths_outside_test_projects() -> None:
    """No argument prints usage; a path no runner owns is reported and fails the run."""
    usage = subprocess.run([str(TEST_SH)], capture_output=True, text=True, check=False)
    assert usage.returncode == USAGE_EXIT
    result = subprocess.run(
        [str(TEST_SH), "README.md"], capture_output=True, text=True, check=False
    )
    assert result.returncode == FAILED_EXIT
    assert result.stdout.startswith("SKIP  README.md")
