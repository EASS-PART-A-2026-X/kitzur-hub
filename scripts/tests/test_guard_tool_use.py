"""The PreToolUse hook asks the owner before a standard changes, and only then."""

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HOOK = ROOT / ".claude" / "hooks" / "guard_tool_use.py"
AGENTS = (ROOT / "AGENTS.md").as_posix()
BLOCKED = 2
ASK = "ask"


def decide(tool: str, tool_input: dict[str, str]) -> tuple[int, str]:
    """Run the hook on one tool call.

    Args:
        tool: Tool name.
        tool_input: The tool's arguments.

    Returns:
        Exit code and the permission decision (empty when the hook stays silent).
    """
    payload = json.dumps({"tool_name": tool, "tool_input": tool_input})
    result = subprocess.run(
        [sys.executable, HOOK], input=payload, capture_output=True, text=True, check=False
    )
    decision = (
        json.loads(result.stdout)["hookSpecificOutput"]["permissionDecision"]
        if (result.stdout.strip())
        else ""
    )
    return result.returncode, decision


def test_wrong_check_command_is_blocked() -> None:
    """A typecheck that differs from CI never counts as a check."""
    assert decide("Bash", {"command": "npx tsc -p ."})[0] == BLOCKED


def test_lint_config_edit_asks_owner() -> None:
    """Every lint config edit goes to the owner."""
    assert decide("Edit", {"file_path": "frontend/biome.json", "new_string": "x"}) == (0, ASK)


def test_code_standards_edit_asks_owner() -> None:
    """An edit inside the Code standards section of AGENTS.md goes to the owner."""
    edit = {"file_path": AGENTS, "old_string": "**No magic strings.**", "new_string": "x"}
    assert decide("Edit", edit) == (0, ASK)


def test_non_guarded_agents_and_lessons_edits_are_free() -> None:
    """Editing non-standard AGENTS.md sections or docs/lessons.md needs no prompt (owner, R5)."""
    agents_edit = {"file_path": AGENTS, "old_string": "## Commands", "new_string": "x"}
    assert decide("Edit", agents_edit) == (0, "")
    lessons = (ROOT / "docs" / "lessons.md").as_posix()
    lessons_edit = {
        "file_path": lessons,
        "old_string": "| What happened | Rule |",
        "new_string": "x",
    }
    assert decide("Edit", lessons_edit) == (0, "")


def test_hook_bypasses_are_blocked() -> None:
    """Skipping hooks with ``commit -n`` or a new hooks path is blocked, like ``--no-verify``."""
    for command in (
        "git commit -n -m x",
        "git commit -anm x",
        "git -c core.hooksPath=/dev/null commit -m x",
        "git config core.hooksPath /tmp/none",
        "git config --unset core.hooksPath",
    ):
        assert decide("Bash", {"command": command})[0] == BLOCKED, command


def test_hook_setup_and_plain_commits_pass() -> None:
    """The documented hooks setup and ordinary commits stay allowed."""
    for command in (
        "git config core.hooksPath scripts/hooks",
        "git config --get core.hooksPath",
        "git commit -m 'fix the -n flag'",
        "git commit --no-edit",
    ):
        assert decide("Bash", {"command": command}) == (0, ""), command


def test_shell_write_to_gate_file_asks_owner() -> None:
    """A redirect, in-place edit, copy or script write to a gate file asks, as an Edit does."""
    for command in (
        "sed -i '' s/a/b/ frontend/biome.json",
        "echo x >> scripts/check_all.sh",
        "cp /tmp/ci.yml .github/workflows/ci.yml",
        "python3 -c \"open('backend/pyproject.toml', 'w')\"",
        "git checkout main -- .claude/hooks/guard_tool_use.py",
    ):
        assert decide("Bash", {"command": command}) == (0, ASK), command


def test_reading_gate_files_is_free() -> None:
    """Reading or diffing a gate file, even with a stderr redirect, needs no prompt."""
    for command in (
        "cat frontend/biome.json",
        "grep -n rules frontend/biome.json 2>/dev/null",
        "git diff scripts/check_all.sh",
    ):
        assert decide("Bash", {"command": command}) == (0, ""), command
