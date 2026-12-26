"""The Stop and edit hooks check the worktree the session works in, not the hook's own."""

import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
from test_worktree_setup import GIT_ENV_VARS, run_git

ROOT = Path(__file__).resolve().parents[2]
HOOKS = Path(".claude") / "hooks"
STOP = HOOKS / "stop_check.py"
EDIT = HOOKS / "check_edited_file.py"
DOC = "docs/plan.md"
BROKEN = "broken"
ALLOWED = 0
BLOCKED = 2
# Stands in for the real checks: fails while the checkout it lives in holds a file named "broken".
FAKE_CHECK_ALL = f"""#!/bin/sh
cd "$(dirname "$0")/.." || exit 1
[ ! -e {BROKEN} ] && exit 0
printf 'FAILED (1):\\n  - %s\\n' "$PWD"
exit 1
"""
# The edit hook imports DOCS from it and runs it as a script.
FAKE_DOC_REFS = f"""DOCS = ("{DOC}",)
if __name__ == "__main__":
    raise SystemExit("stale reference")
"""


@pytest.fixture
def checkouts(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> tuple[Path, Path]:
    """Create a repository holding the real hooks and fake checks, and a linked worktree of it.

    Args:
        tmp_path: Pytest temporary folder.
        monkeypatch: Pytest monkeypatch.

    Returns:
        Tuple of ``(main_checkout, worktree)``.
    """
    for var in GIT_ENV_VARS:
        monkeypatch.delenv(var, raising=False)
    main = tmp_path / "main"
    worktree = tmp_path / "worktree"
    shutil.copytree(ROOT / HOOKS, main / HOOKS, ignore=shutil.ignore_patterns("__pycache__"))
    (main / ".gitignore").write_text("__pycache__/\n")
    (main / "docs").mkdir()
    (main / DOC).write_text("plan\n")
    (main / "scripts").mkdir()
    (main / "scripts" / "check_doc_refs.py").write_text(FAKE_DOC_REFS)
    check_all = main / "scripts" / "check_all.sh"
    check_all.write_text(FAKE_CHECK_ALL)
    check_all.chmod(0o755)
    run_git(main, "init", "-q")
    run_git(main, "add", ".")
    run_git(main, "commit", "-q", "-m", "init")
    run_git(main, "worktree", "add", "-q", "-b", "work", str(worktree))
    return main, worktree


def run_hook(hook: Path, payload: dict[str, object]) -> subprocess.CompletedProcess[str]:
    """Run one hook file as Claude Code does.

    Args:
        hook: Hook file, in the checkout the session was started from.
        payload: The hook input.

    Returns:
        Completed process result.
    """
    return subprocess.run(
        [sys.executable, hook],
        input=json.dumps(payload),
        capture_output=True,
        text=True,
        check=False,
    )


def test_stop_hook_blocks_once_then_passes_in_a_worktree(checkouts: tuple[Path, Path]) -> None:
    """Failing checks block, the same failure again may stop, and passing checks reset the guard."""
    _main, worktree = checkouts
    hook = worktree / STOP
    again = {"cwd": str(worktree), "stop_hook_active": True}
    (worktree / BROKEN).touch()
    first = run_hook(hook, {"cwd": str(worktree)})
    assert first.returncode == BLOCKED, first.stderr
    repeated = run_hook(hook, again)
    assert repeated.returncode == ALLOWED, repeated.stderr
    assert "still fail" in repeated.stderr

    (worktree / BROKEN).rename(worktree / "fixed")
    passing = run_hook(hook, again)
    assert (passing.returncode, passing.stderr) == (ALLOWED, "")
    (worktree / BROKEN).touch()
    assert run_hook(hook, again).returncode == BLOCKED


def test_stop_hook_checks_the_tree_of_the_session(checkouts: tuple[Path, Path]) -> None:
    """The main checkout's hook checks the worktree (even from a subfolder), and only that one."""
    main, worktree = checkouts
    (worktree / BROKEN).touch()
    blocked = run_hook(main / STOP, {"cwd": str(worktree / "docs")})
    assert blocked.returncode == BLOCKED, blocked.stderr
    assert str(worktree) in blocked.stderr

    (worktree / BROKEN).unlink()
    (main / BROKEN).touch()
    assert run_hook(main / STOP, {"cwd": str(worktree)}).returncode == ALLOWED


def test_stop_hook_outside_the_repository_checks_its_own_checkout(
    checkouts: tuple[Path, Path], tmp_path: Path
) -> None:
    """A session that moved to a folder of no or another repository cannot skip the checks."""
    main, _worktree = checkouts
    other = tmp_path / "other"
    other.mkdir()
    (main / BROKEN).touch()
    assert run_hook(main / STOP, {"cwd": str(other)}).returncode == BLOCKED
    run_git(other, "init", "-q")
    assert run_hook(main / STOP, {"cwd": str(other)}).returncode == BLOCKED


def test_edit_hook_checks_a_file_of_another_worktree(checkouts: tuple[Path, Path]) -> None:
    """The main checkout's edit hook runs the per-file checks on a file edited in a worktree."""
    main, worktree = checkouts
    edit = {"tool_input": {"file_path": str(worktree / DOC)}}
    result = run_hook(main / EDIT, edit)
    assert result.returncode == BLOCKED
    assert result.stderr.startswith(f"{DOC} breaks a project check")


def test_edit_hook_ignores_files_outside_the_repository(
    checkouts: tuple[Path, Path], tmp_path: Path
) -> None:
    """A scratch file is not held to the project's rules."""
    main, _worktree = checkouts
    scratch = tmp_path / "plan.md"
    scratch.write_text(chr(0x2014))
    assert run_hook(main / EDIT, {"tool_input": {"file_path": str(scratch)}}).returncode == ALLOWED
