"""The pull request check catches what local hooks can skip: Git text, title and gate changes."""

import subprocess
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import check_pr
from gates import EM_DASH, guarded_text, text_problems

AGENTS_MD = (
    "# AGENTS.md\nintro\n## Hard rules\n1. rule\n## Workflow\n- step\n## Code standards\n1. std\n"
)


def test_attribution_and_em_dash_are_problems() -> None:
    """Hard rules 2 and 9 hold for commit and PR text alike."""
    assert text_problems("c", "feat: x\n\nCo-Authored-By: Claude <noreply@anthropic.com>")
    assert text_problems("c", "Generated with [Claude Code](https://claude.ai/code)")
    assert text_problems("c", f"feat: a {EM_DASH} b")
    assert text_problems("c", "feat: a - b, c: d") == []


def test_title_needs_its_base_prefix_once() -> None:
    """``[MAIN] - `` for main and stacked PRs, ``[STAGING] - `` for staging, never doubled."""
    assert check_pr.title_problems("[MAIN] - Add x", "main") == []
    assert check_pr.title_problems("[MAIN] - Add x", "ux/some-stage") == []
    assert check_pr.title_problems("[STAGING] - Add x", "staging") == []
    assert check_pr.title_problems("Add x", "main")
    assert check_pr.title_problems("[MAIN] - [MAIN] - Add x", "main")
    assert check_pr.title_problems("[MAIN] - Add x", "staging")


def test_guarded_text_ignores_free_sections() -> None:
    """A Workflow edit leaves the guarded text equal; a Hard rules edit changes it."""
    workflow = AGENTS_MD.replace("- step", "- other step")
    rules = AGENTS_MD.replace("1. rule", "1. looser rule")
    assert guarded_text(workflow) == guarded_text(AGENTS_MD)
    assert guarded_text(rules) != guarded_text(AGENTS_MD)
    assert "Workflow" not in guarded_text(AGENTS_MD)


def commit(repo: Path, files: dict[str, str]) -> str:
    """Write files and commit them in a throwaway repo.

    Args:
        repo: The repo folder.
        files: Relative path to content.

    Returns:
        The new commit's sha.
    """
    for name, text in files.items():
        (repo / name).parent.mkdir(parents=True, exist_ok=True)
        (repo / name).write_text(text)
    git = ["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@t", "-c"]
    subprocess.run([*git, "core.hooksPath=", "add", "-A"], check=True)
    subprocess.run([*git, "core.hooksPath=", "commit", "-qm", "x"], check=True)
    return check_pr.git("rev-parse", "HEAD").strip()


@pytest.fixture
def repo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A throwaway repo with AGENTS.md and a source file, set as the check's root."""
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    monkeypatch.setattr(check_pr, "ROOT", tmp_path)
    commit(tmp_path, {"AGENTS.md": AGENTS_MD, "src/app.py": "x = 1\n"})
    return tmp_path


def test_changed_gates_lists_configs_and_guarded_agents_sections(repo: Path) -> None:
    """Gate files and a Hard rules edit count; app code and a Workflow edit do not."""
    base = check_pr.git("rev-parse", "HEAD").strip()
    commit(repo, {"src/app.py": "x = 2\n", "AGENTS.md": AGENTS_MD.replace("- step", "- new")})
    assert check_pr.changed_gates(base) == []
    commit(repo, {"frontend/biome.json": "{}", "AGENTS.md": AGENTS_MD.replace("1. rule", "1. r")})
    assert check_pr.changed_gates(base) == ["frontend/biome.json", "AGENTS.md"]


def test_gate_change_is_listed_not_failed(
    repo: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    """A PR that edits a gate passes, and the gate shows in a notice and the job summary."""
    base = check_pr.git("rev-parse", "HEAD").strip()
    commit(repo, {"scripts/check_all.sh": "echo\n"})
    summary = repo / "summary.md"
    monkeypatch.setenv("PR_TITLE", "[MAIN] - Gates")
    monkeypatch.setenv(check_pr.STEP_SUMMARY, str(summary))
    assert check_pr.pr_problems(base, "main") == []
    check_pr.report_gates(base)
    assert "::notice title=Gate files changed::scripts/check_all.sh" in capsys.readouterr().out
    assert "`scripts/check_all.sh`" in summary.read_text(encoding="utf-8")
