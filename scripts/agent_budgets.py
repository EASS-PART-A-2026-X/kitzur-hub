"""How much of each agent instruction file the model may see, and how to measure it.

Used by ``scripts/check_agent_config.py``. Every line and byte here loads into an agent's context
(the root file in every session, a folder file when the agent opens a file there, a skill's
description in every session), so each kind of file has a line budget and, where long lines can
hide size, a byte budget. HTML comments are free: Claude Code strips them before loading.

Lower a budget when a file shrinks; raising one is the owner's call (AGENTS.md hard rule 10).
"""

import re

AGENTS = "AGENTS.md"
ROOT_BUDGET = 110
FOLDER_BUDGET = 60
# Bytes the model sees, about four per token.
ROOT_BYTES = 9_000
FOLDER_BYTES = 3_500
COMMANDS = ".claude/commands/"
SKILLS = ".claude/skills/"
SKILL_FILE = "SKILL.md"
BUDGETS = {COMMANDS: 40, SKILLS: 300, ".claude/agents/": 150}
# Skill descriptions load in every session so Claude can pick a skill; the body loads on use.
SKILL_DESCRIPTION_CHARS = 250
COMMENT = re.compile(r"<!--.*?-->", re.DOTALL)
FRONT_MATTER = re.compile(r"\A---\n(.*?)\n---\n", re.DOTALL)
DESCRIPTION = re.compile(r"^description:\s*(.+)$", re.MULTILINE)


def model_lines(text: str) -> list[str]:
    """Return the non-blank lines of ``text`` that the model sees (HTML comments removed)."""
    return [line for line in COMMENT.sub("", text).splitlines() if line.strip()]


def model_bytes(text: str) -> int:
    """Return the UTF-8 size of what the model sees of ``text`` (HTML comments removed)."""
    return len("\n".join(model_lines(text)).encode("utf-8"))


def budget_for(rel: str) -> int:
    """Return how many lines the model may see of the agent file at ``rel``."""
    if rel == AGENTS:
        return ROOT_BUDGET
    return next((n for folder, n in BUDGETS.items() if rel.startswith(folder)), FOLDER_BUDGET)


def bytes_budget_for(rel: str) -> int | None:
    """Return how many bytes the model may see of the agent file at ``rel``, if it has a limit."""
    if rel == AGENTS:
        return ROOT_BYTES
    if rel.endswith(AGENTS):
        return FOLDER_BYTES
    return None


def over_budget(rel: str, text: str) -> list[str]:
    """Return a message for each budget the agent file at ``rel`` breaks.

    Args:
        rel: File relative to the repository root.
        text: The file's content.

    Returns:
        Messages, empty when the file fits.
    """
    found: list[str] = []
    lines = len(model_lines(text))
    if lines > budget_for(rel):
        found.append(
            f"{lines} lines > budget {budget_for(rel)}: move text to a rule, skill or check"
        )
    byte_budget = bytes_budget_for(rel)
    size = model_bytes(text)
    if byte_budget is not None and size > byte_budget:
        found.append(f"{size} bytes > budget {byte_budget}: move text to a skill or check")
    return found


def skill_problem(rel: str, text: str) -> str:
    """Return why a skill would not load well, or an empty string when it is fine.

    Args:
        rel: File relative to the repository root.
        text: The file's content.

    Returns:
        A missing or too long front-matter description; empty for other files.
    """
    if not (rel.startswith(SKILLS) and rel.endswith(SKILL_FILE)):
        return ""
    front = FRONT_MATTER.match(text)
    described = DESCRIPTION.search(front.group(1)) if front else None
    if not described:
        return "add front matter with a `description:`, or Claude Code never loads it on demand"
    size = len(described.group(1).strip())
    if size > SKILL_DESCRIPTION_CHARS:
        return f"description is {size} chars > {SKILL_DESCRIPTION_CHARS}: every session loads it"
    return ""
