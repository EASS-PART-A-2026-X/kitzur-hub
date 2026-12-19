"""Tests for scripts/worktree_setup.sh (offline, no network calls)."""

import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "worktree_setup.sh"
GIT_ENV_VARS = ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE")


def run_git(cwd: Path, *args: str) -> subprocess.CompletedProcess[str]:
    """Run a git command with a deterministic local identity.

    Args:
        cwd: Repository or worktree path.
        args: Git arguments.

    Returns:
        Completed process result.
    """
    return subprocess.run(
        ["git", "-c", "user.name=Test", "-c", "user.email=test@example.com", *args],
        cwd=cwd,
        capture_output=True,
        text=True,
        check=True,
    )


@pytest.fixture
def worktree_pair(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> tuple[Path, Path]:
    """Create a donor git repository with node_modules and a linked child worktree.

    Args:
        tmp_path: Pytest temporary folder.
        monkeypatch: Pytest monkeypatch.

    Returns:
        Tuple of ``(donor_repo, child_worktree)``.
    """
    for var in GIT_ENV_VARS:
        monkeypatch.delenv(var, raising=False)
    donor = tmp_path / "donor"
    child = tmp_path / "child"
    donor.mkdir()
    (donor / "scripts" / "hooks").mkdir(parents=True)
    (donor / "frontend").mkdir(parents=True)
    shutil.copy2(SCRIPT, donor / "scripts" / "worktree_setup.sh")
    (donor / "scripts" / "worktree_setup.sh").chmod(0o755)
    (donor / "frontend" / "package-lock.json").write_text('{"lockfileVersion": 3}\n')
    run_git(donor, "init", "-q")
    run_git(donor, "add", ".")
    run_git(donor, "commit", "-q", "-m", "init")

    pkg_dir = donor / "frontend" / "node_modules" / "pkg"
    bin_dir = donor / "frontend" / "node_modules" / ".bin"
    pkg_dir.mkdir(parents=True)
    bin_dir.mkdir(parents=True)
    (pkg_dir / "tool.js").write_text("console.log('ok');\n")
    (bin_dir / "tool").symlink_to("../pkg/tool.js")

    run_git(donor, "worktree", "add", "-q", "-b", "child", str(child))
    return donor, child


def test_help_exits_zero() -> None:
    """Running with ``--help`` exits cleanly and prints usage."""
    result = subprocess.run([str(SCRIPT), "--help"], capture_output=True, text=True, check=False)
    assert result.returncode == 0
    assert "worktree_setup.sh" in result.stdout


def test_clones_matching_node_modules_and_enables_hooks(
    worktree_pair: tuple[Path, Path],
) -> None:
    """Child worktree clones matching node_modules with relative symlinks and enables hooks."""
    _donor, child = worktree_pair
    setup = child / "scripts" / "worktree_setup.sh"
    first = subprocess.run(
        [str(setup), "--skip-python"],
        cwd=child,
        capture_output=True,
        text=True,
        check=False,
    )
    assert first.returncode == 0, first.stdout + first.stderr
    assert "worktree-setup: ready" in first.stdout
    assert (child / "frontend" / "node_modules" / "pkg" / "tool.js").is_file()
    tool_link = child / "frontend" / "node_modules" / ".bin" / "tool"
    assert tool_link.is_symlink()
    assert tool_link.readlink() == Path("../pkg/tool.js")
    hooks_path = run_git(child, "config", "core.hooksPath").stdout.strip()
    assert hooks_path == "scripts/hooks"

    second = subprocess.run(
        [str(setup), "--skip-python"],
        cwd=child,
        capture_output=True,
        text=True,
        check=False,
    )
    assert second.returncode == 0, second.stdout + second.stderr
    assert "already present" in second.stdout


def test_mismatched_lockfile_skips_stale_clone(worktree_pair: tuple[Path, Path]) -> None:
    """Mismatched package-lock.json refuses to clone stale node_modules and plans npm ci."""
    _donor, child = worktree_pair
    (child / "frontend" / "package-lock.json").write_text('{"lockfileVersion": 3, "v": 2}\n')
    setup = child / "scripts" / "worktree_setup.sh"
    result = subprocess.run(
        [str(setup), "--skip-python", "--dry-run"],
        cwd=child,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert "npm ci" in result.stdout
    assert "worktree-setup: dry-run" in result.stdout
    assert not (child / "frontend" / "node_modules").exists()
