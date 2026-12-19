"""Tests for scripts/impact.sh (read-only grep over the repo)."""

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "impact.sh"
# A limit defined once in contracts and used by the AI service: stable across features.
KNOWN_NAME = "SUMMARY_WHAT_MAX"
MISSING_NAME = "kh_no_such_name_anywhere"
USAGE_EXIT = 2


def run(*args: str) -> subprocess.CompletedProcess[str]:
    """Run impact.sh with the given arguments.

    Args:
        args: Names to look up.

    Returns:
        Completed process result.
    """
    return subprocess.run([str(SCRIPT), *args], capture_output=True, text=True, check=False)


def test_lists_files_by_area() -> None:
    """A contract limit is reported under contracts with its defining file."""
    result = run(KNOWN_NAME)
    assert result.returncode == 0
    assert "  contracts\n" in result.stdout
    assert "contracts/kitzur_contracts/limits.py:" in result.stdout


def test_reports_no_matches() -> None:
    """An unknown name says so instead of printing nothing."""
    result = run(MISSING_NAME)
    assert result.returncode == 0
    assert "no matches" in result.stdout


def test_needs_a_name() -> None:
    """Running without a name prints usage and fails."""
    result = run()
    assert result.returncode == USAGE_EXIT
    assert "Usage:" in result.stdout
