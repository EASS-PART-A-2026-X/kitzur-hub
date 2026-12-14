"""PreToolUse hook: stop wrong commands, and send standard-relaxing edits to the owner.

- Bash: a hand-picked check command that differs from CI (``tsc -p``, bare ``npx tsc``, ``uvx``)
  or a bypass (``--no-verify``) is blocked with the right command to use instead.
- Edit/Write: a change that relaxes a standard (lint config, plugin, suppression budget, the
  Hard rules and Code standards in AGENTS.md, this hook's settings) or adds a suppression
  comment is not decided by the agent: the hook answers "ask", so the owner approves it in the
  permission prompt (AGENTS.md hard rule 10).
"""

import json
import re
import sys
from pathlib import Path

BLOCK = 2
BASH = "Bash"
WRONG_COMMANDS = (
    (re.compile(r"\btsc\s+-p\b|\bnpx\s+tsc\b"), "Use `npm run typecheck` (tsc -b, as CI does)."),
    (re.compile(r"\buvx\b"), "Use the locked tool: `uv run <tool>` inside the service folder."),
    (re.compile(r"--no-verify\b"), "Hooks are project rules; fix the failure instead."),
    (re.compile(r"\bbiome\s+\S*\s*--(?:skip|only)\b"), "Run every rule: `npm run lint`."),
)
GUARDED_FILES = re.compile(
    r"(?:^|/)(?:pyproject\.toml|ruff\.toml|biome\.json|tsconfig[\w.]*\.json)$"
    r"|\.grit$|(?:^|/)scripts/check_\w+\.(?:py|sh)$"
    r"|(?:^|/)(?:scripts/hooks|\.claude/hooks|\.github/workflows)/|(?:^|/)\.claude/settings[\w.]*\.json$"
)
AGENTS = "AGENTS.md"
# The AGENTS.md sections that hold standards; the rest (lessons, commands) may change freely.
GUARDED_SECTIONS = ("## Hard rules", "## Code standards")
SECTION = "\n## "
SUPPRESSION = re.compile(
    r"noqa|biome-ignore|@ts-(?:ignore|expect-error|nocheck)|type:\s*ignore|standards: allow"
)


def ask(reason: str) -> int:
    """Answer "ask" so the owner decides in the permission prompt.

    Args:
        reason: Shown to the owner and to Claude.

    Returns:
        0 (the decision travels in the JSON on stdout).
    """
    decision = {
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "ask",
            "permissionDecisionReason": reason,
        }
    }
    print(json.dumps(decision))
    return 0


def touches_standards(path: str, data: dict[str, str]) -> bool:
    """Return True when an AGENTS.md change lands in a guarded section.

    Args:
        path: The edited file.
        data: The tool input; a whole-file ``Write`` always counts.

    Returns:
        Whether the owner must approve.
    """
    old = data.get("old_string", "")
    file = Path(path)
    if not old or not file.is_file():
        return True
    text = file.read_text(encoding="utf-8")
    at = text.find(old)
    if at < 0:
        return True
    start = text.rfind(SECTION, 0, at) + 1
    return text.startswith(GUARDED_SECTIONS, start)


def main() -> int:
    """Read the hook payload and block, ask or allow.

    Returns:
        2 to block (stderr goes to Claude), else 0.
    """
    payload = json.load(sys.stdin)
    tool = payload.get("tool_name", "")
    data = payload.get("tool_input", {})
    if tool == BASH:
        command = data.get("command", "")
        for pattern, advice in WRONG_COMMANDS:
            if pattern.search(command):
                print(
                    f"Blocked `{command}`: {advice} Or run scripts/check_all.sh.", file=sys.stderr
                )
                return BLOCK
        return 0
    path = data.get("file_path", "")
    added = data.get("new_string", "") + data.get("content", "")
    added += "".join(edit.get("new_string", "") for edit in data.get("edits", []))
    if Path(path).name == AGENTS and touches_standards(path, data):
        return ask(f"{path}: Hard rules and Code standards are the owner's. Needs his OK.")
    if GUARDED_FILES.search(path):
        return ask(f"{path} holds a project standard or gate. Changing it needs the owner's OK.")
    if SUPPRESSION.search(added):
        return ask("This edit adds a lint suppression. The owner approves each one (budget).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
