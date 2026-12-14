"""Tests for the docs reference checker."""

import subprocess
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import check_doc_refs as checker

# Git hook environments export these; clear them so tmp_path runs as its own repository.
GIT_ENV_VARS = ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE")


@pytest.fixture
def repo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A git repository with one module and a README, used as the checker's root.

    Args:
        tmp_path: Pytest temporary folder.
        monkeypatch: Pytest monkeypatch.

    Returns:
        The repository folder.
    """
    for var in GIT_ENV_VARS:
        monkeypatch.delenv(var, raising=False)
    (tmp_path / "app").mkdir()
    (tmp_path / "app" / "worker.py").write_text("def complete(session):\n    return session\n")
    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    monkeypatch.setattr(checker, "ROOT", tmp_path)
    return tmp_path


def test_removed_name_is_stale(repo: Path) -> None:
    """A snake_case name that is gone from the code fails (the on_commit drift)."""
    (repo / "README.md").write_text("Finish runs `on_commit(session)` in one transaction.\n")
    assert checker.main(["README.md"]) == 1


def test_present_names_and_paths_pass(repo: Path) -> None:
    """Names and paths that exist pass; prose, commands and other tools' paths are skipped."""
    text = "`complete(session)` in `app/worker.py`, run `uv run pytest`, model `vendor/model`.\n"
    (repo / "README.md").write_text(text)
    assert checker.main(["README.md"]) == 0


def test_renamed_file_is_stale(repo: Path) -> None:
    """A path under a real folder that no longer exists fails."""
    (repo / "README.md").write_text("See `app/queue.py`.\n")
    assert checker.main(["README.md"]) == 1


def test_plan_checks_names_not_paths(repo: Path) -> None:
    """The plan may name future files, but not removed code."""
    (repo / "docs").mkdir()
    (repo / "docs" / "plan.md").write_text("Add `app/future.py`.\n")
    assert checker.main(["docs/plan.md"]) == 0
    (repo / "docs" / "plan.md").write_text("Runs with atomic `on_commit`.\n")
    assert checker.main(["docs/plan.md"]) == 1
