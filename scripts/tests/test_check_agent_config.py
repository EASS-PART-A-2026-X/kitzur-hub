"""Tests for the agent instruction files checker."""

import json
import subprocess
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import agent_budgets as budgets
import check_agent_config as checker

# Git hook environments export these; clear them so tmp_path runs as its own repository.
GIT_ENV_VARS = ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE")
ROOT_RULES = """# Rules

## Hard rules
1. Keep code small and run every documented check before writing it down.
   <!-- enforced-by: scripts/gate.py -->
2. Ask the owner first.
   <!-- enforced-by: manual: judgment -->

## Commands
Run the checks.
"""


def write(root: Path, rel: str, text: str) -> None:
    """Write one file, creating its folders.

    Args:
        root: Repository root.
        rel: Path relative to the root.
        text: Content.
    """
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)


@pytest.fixture
def repo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A clean repository: root and backend rules with shims, a gate script and a hook.

    Args:
        tmp_path: Pytest temporary folder.
        monkeypatch: Pytest monkeypatch.

    Returns:
        The repository folder.
    """
    for var in GIT_ENV_VARS:
        monkeypatch.delenv(var, raising=False)
    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    write(tmp_path, "AGENTS.md", ROOT_RULES)
    write(tmp_path, "CLAUDE.md", "@AGENTS.md\n")
    write(tmp_path, "backend/AGENTS.md", "# Backend\nUse the session helper.\n")
    write(tmp_path, "backend/CLAUDE.md", "@AGENTS.md\n")
    write(tmp_path, "scripts/gate.py", "")
    hook = {"hooks": {"Stop": [{"command": 'python3 "$CLAUDE_PROJECT_DIR"/scripts/gate.py'}]}}
    write(tmp_path, ".claude/settings.json", json.dumps(hook))
    monkeypatch.setattr(checker.check_doc_refs, "DOCS", ("AGENTS.md", "backend/AGENTS.md"))
    return tmp_path


def checks(root: Path) -> set[str]:
    """Run the checker and keep the check names it reports.

    Args:
        root: Repository root.

    Returns:
        Names of the failing checks.
    """
    return {finding.check for finding in checker.check_repo(root)}


def test_clean_repo_passes(repo: Path) -> None:
    """Shims, owners, budgets and hooks that are all in place report nothing."""
    assert checks(repo) == set()


def test_rule_without_owner_fails(repo: Path) -> None:
    """A rule that does not say what enforces it is caught (the prose-only rule)."""
    text = ROOT_RULES.replace("   <!-- enforced-by: manual: judgment -->\n", "")
    write(repo, "AGENTS.md", text)
    assert checks(repo) == {"owner"}


def test_owner_naming_a_missing_file_fails(repo: Path) -> None:
    """An enforcer that was deleted or renamed is caught."""
    (repo / "scripts" / "gate.py").unlink()
    write(repo, ".claude/settings.json", "{}")
    assert checks(repo) == {"owner"}


def test_partial_owner_checks_only_its_paths(repo: Path) -> None:
    """``path; manual: gap`` passes when the path exists, whatever the gap text says."""
    partial = "scripts/gate.py; manual: misses the frontend/missing.ts case"
    write(repo, "AGENTS.md", ROOT_RULES.replace("manual: judgment", partial))
    assert checks(repo) == set()


def test_folder_rules_without_shim_fail(repo: Path) -> None:
    """Claude Code never loads a folder AGENTS.md that has no CLAUDE.md beside it."""
    (repo / "backend" / "CLAUDE.md").unlink()
    assert checks(repo) == {"shim"}


def test_shim_with_rules_fails(repo: Path) -> None:
    """A CLAUDE.md that grows its own rules splits the source of truth."""
    write(repo, "CLAUDE.md", "@AGENTS.md\nAlso run lint.\n")
    assert checks(repo) == {"shim"}


def test_import_outside_shim_fails(repo: Path) -> None:
    """An ``@path`` import loads its file in every session; a code span is only a mention."""
    write(repo, "backend/AGENTS.md", "# Backend\nSee @docs/plan.md and the `@AGENTS.md` shim.\n")
    assert checks(repo) == {"import"}


def test_copied_root_sentence_fails(repo: Path) -> None:
    """A root rule pasted into a folder file is two copies that will drift."""
    copy = "Keep code small and run every documented check before writing it down.\n"
    write(repo, "backend/AGENTS.md", "# Backend\n" + copy)
    assert checks(repo) == {"duplicate"}


def test_over_budget_fails_but_comments_are_free(repo: Path) -> None:
    """Lines the model sees count; HTML comments, which Claude Code strips, do not."""
    comments = "<!-- note -->\n" * (budgets.FOLDER_BUDGET + 1)
    write(repo, "backend/AGENTS.md", "# Backend\n" + comments)
    assert checks(repo) == set()
    lines = "".join(f"Rule number {n}.\n" for n in range(budgets.FOLDER_BUDGET + 1))
    write(repo, "backend/AGENTS.md", lines)
    assert checks(repo) == {"budget"}


def test_agents_file_missing_from_doc_refs_fails(repo: Path) -> None:
    """A new folder AGENTS.md must also be read by the docs reference check."""
    write(repo, "ai-service/AGENTS.md", "# AI\nOffline tests.\n")
    write(repo, "ai-service/CLAUDE.md", "@AGENTS.md\n")
    assert checks(repo) == {"unchecked"}


def test_hook_to_missing_file_fails(repo: Path) -> None:
    """A hook whose script was renamed silently stops enforcing anything."""
    hook = {"hooks": {"Stop": [{"command": 'python3 "$CLAUDE_PROJECT_DIR"/scripts/gone.py'}]}}
    write(repo, ".claude/settings.json", json.dumps(hook))
    assert checks(repo) == {"hook"}


def test_command_over_budget_fails(repo: Path) -> None:
    """Slash commands get a tighter budget than folder rules."""
    budget = budgets.BUDGETS[budgets.COMMANDS]
    write(repo, ".claude/commands/stage.md", "".join(f"Step {n}.\n" for n in range(budget + 1)))
    assert checks(repo) == {"budget"}


def test_long_lines_over_byte_budget_fail(repo: Path) -> None:
    """A few very long lines fit the line budget but not the byte budget."""
    line = "word " * (budgets.FOLDER_BYTES // 10) + "\n"
    write(repo, "backend/AGENTS.md", "# Backend\n" + line * 3)
    assert checks(repo) == {"budget"}


def test_skill_needs_a_short_description(repo: Path) -> None:
    """A skill with no description never loads; a long one costs every session."""
    skill = ".claude/skills/demo/SKILL.md"
    write(repo, skill, "# Demo\nSteps.\n")
    assert checks(repo) == {"skill"}
    long = "x" * (budgets.SKILL_DESCRIPTION_CHARS + 1)
    write(repo, skill, f"---\nname: demo\ndescription: {long}\n---\n# Demo\n")
    assert checks(repo) == {"skill"}
    write(repo, skill, "---\nname: demo\ndescription: Use when demoing.\n---\n# Demo\n")
    assert checks(repo) == set()


def test_real_repository_passes() -> None:
    """The project's own agent files meet every check."""
    assert checker.check_repo(checker.ROOT) == []
