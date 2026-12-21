"""PreToolUse hook: stop wrong commands, and send standard-relaxing edits to the owner.

- Bash: a hand-picked check command that differs from CI (``tsc -p``, bare ``npx tsc``, ``uvx``)
  or a bypass (``--no-verify``, ``commit -n``, a changed ``core.hooksPath``) is blocked with the
  right command to use instead. A shell write to a gate file (redirect, ``sed -i``, ``cp``) asks,
  as an Edit would. CI's ``owner-approved-gates`` label check catches what this heuristic misses.
- Edit/Write: a change that relaxes a standard (lint config, plugin, suppression budget, the
  Hard rules and Code standards in AGENTS.md, this hook's settings) or adds a suppression
  comment is not decided by the agent: the hook answers "ask", so the owner approves it in the
  permission prompt (AGENTS.md hard rule 10).
"""

import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))

from gates import AGENTS, GUARDED_FILES, GUARDED_SECTIONS, SECTION

BLOCK = 2
BASH = "Bash"
WRONG_COMMANDS = (
    (re.compile(r"\btsc\s+-p\b|\bnpx\s+tsc\b"), "Use `npm run typecheck` (tsc -b, as CI does)."),
    (re.compile(r"\buvx\b"), "Use the locked tool: `uv run <tool>` inside the service folder."),
    (re.compile(r"--no-verify\b"), "Hooks are project rules; fix the failure instead."),
    (re.compile(r"\bbiome\s+\S*\s*--(?:skip|only)\b"), "Run every rule: `npm run lint`."),
    (
        re.compile(
            r"core\.hooksPath(?:=|\s+(?!scripts/hooks\b)\S)|--unset\b[^;&|]*core\.hooksPath"
        ),
        "The hooks path stays `scripts/hooks`.",
    ),
)
# Shell writes: an in-place edit, a copy, move or delete, a git restore, or a script that writes.
SHELL_WRITE = re.compile(
    r"\b(?:sed|perl|ruby)\b[^;&|]*\s-i|(?:^|[\s;&|(])(?:tee|cp|mv|rm|ln|install|truncate|dd)\s"
    r"|\bgit\s+(?:checkout|restore|apply|am|mv|rm)\b|\bwrite_text\b|\bopen\("
)
REDIRECT_TARGET = re.compile(r">>?\s*([^\s;&|)]+)")
PATH_WORD = re.compile(r"[\w./-]+")
# `git commit -n` skips the hooks; matched with quoted text removed, so a message with "-n" passes.
COMMIT_NO_HOOKS = re.compile(r"\bgit\s+commit\b[^;&|]*\s-(?!-)[a-zA-Z]*n[a-zA-Z]*(?=\s|$)")
QUOTED = re.compile(r"'[^']*'|\"[^\"]*\"")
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


def shell_writes_gate(command: str) -> bool:
    """Return True when a shell command looks like it writes a gate file.

    Args:
        command: The Bash command.

    Returns:
        Whether the owner must approve, as for an Edit of the same file.
    """
    if any(GUARDED_FILES.search(target) for target in REDIRECT_TARGET.findall(command)):
        return True
    words = PATH_WORD.findall(command)
    return bool(SHELL_WRITE.search(command)) and any(GUARDED_FILES.search(w) for w in words)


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
        if COMMIT_NO_HOOKS.search(QUOTED.sub("", command)):
            print(f"Blocked `{command}`: `-n` skips the hooks; fix the failure.", file=sys.stderr)
            return BLOCK
        if shell_writes_gate(command):
            return ask("This command writes a gate file. Changing it needs the owner's OK.")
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
