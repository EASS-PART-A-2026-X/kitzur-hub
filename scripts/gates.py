"""What counts as a project gate, and what Git text may not say: defined once.

Used by the PreToolUse hook (``.claude/hooks/guard_tool_use.py``), the ``commit-msg`` hook and the
pull request check in CI (``scripts/check_pr.py``), so the three can never disagree.
"""

import re

# Lint configs, Biome plugins, check scripts and their limits, eval thresholds, hooks, CI and agent
# settings (AGENTS.md hard rule 10).
GUARDED_FILES = re.compile(
    r"(?:^|/)(?:pyproject\.toml|ruff\.toml|biome\.json|tsconfig[\w.]*\.json)$"
    r"|\.grit$|(?:^|/)scripts/(?:check_\w+\.(?:py|sh)|(?:gates|agent_budgets|repo_files)\.py)$"
    r"|(?:^|/)evals/suites\.py$"
    r"|(?:^|/)(?:scripts/hooks|\.claude/hooks|\.github/workflows)/|(?:^|/)\.claude/settings[\w.]*\.json$"
)
AGENTS = "AGENTS.md"
# The AGENTS.md sections that hold standards; the rest (workflow, commands) may change freely.
GUARDED_SECTIONS = ("## Hard rules", "## Code standards")
SECTION = "\n## "
# Hard rule 9: no AI attribution in commits or PRs.
AI_ATTRIBUTION = re.compile(
    r"co-authored-by:.*(?:claude|anthropic|openai|copilot|cursor)"
    r"|generated with \[?(?:claude|chatgpt|cursor|copilot)"
    r"|claude-session|claude\.ai/code|noreply@anthropic\.com",
    re.IGNORECASE,
)
# Hard rule 2, written as an escape so this file passes its own repo check.
EM_DASH = "\u2014"


def guarded_text(agents_md: str) -> str:
    """Return only the guarded sections of an AGENTS.md text.

    Args:
        agents_md: The whole file.

    Returns:
        The Hard rules and Code standards sections joined, so two versions compare equal when
        only the free sections changed.
    """
    heading = SECTION.lstrip()
    parts = agents_md.split(SECTION)[1:]
    return SECTION.join(part for part in parts if (heading + part).startswith(GUARDED_SECTIONS))


def text_problems(where: str, text: str) -> list[str]:
    """List the hard rule 2 and 9 breaks in one commit message or PR text.

    Args:
        where: Names the text in the message, such as ``commit 1a2b3c4d``.
        text: The text to scan.

    Returns:
        One line per problem; empty when the text is clean.
    """
    problems = []
    if AI_ATTRIBUTION.search(text):
        problems.append(f"{where}: remove the AI attribution (AGENTS.md hard rule 9).")
    if EM_DASH in text:
        problems.append(
            f"{where}: replace the em dash with a colon, comma or hyphen (hard rule 2)."
        )
    return problems
