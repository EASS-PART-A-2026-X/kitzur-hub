"""Fail when the agent instruction files drift from how Claude Code loads them.

Agent-facing text costs context in every session, so this keeps it small, loaded on purpose and
honest about what enforces it:

- ``budget``: a file is over its line budget. HTML comments are free: Claude Code strips them.
- ``shim``: a ``CLAUDE.md`` is anything but the one line ``@AGENTS.md``, or an ``AGENTS.md`` has
  no ``CLAUDE.md`` beside it (Claude Code would never load that folder's rules).
- ``import``: an ``@path`` import outside the shims (it loads in every session, hiding size).
- ``owner``: a numbered rule in an owned section has no ``<!-- enforced-by: ... -->`` line, or
  that line names a file that does not exist. The line lists the files that enforce the rule,
  ``manual: <reason>`` for a rule no tool checks, or both (``a.py, b.toml; manual: <gap>``) when a
  tool covers only part of it.
- ``duplicate``: a root ``AGENTS.md`` sentence copied into another agent file (copies drift).
- ``unchecked``: an ``AGENTS.md`` that ``scripts/check_doc_refs.py`` does not read.
- ``hook``: a hook in ``.claude/settings.json`` runs a file that does not exist.

Run: ``python3 scripts/check_agent_config.py``.
"""

import json
import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import check_doc_refs

ROOT = Path(__file__).resolve().parent.parent
AGENTS = "AGENTS.md"
CLAUDE = "CLAUDE.md"
SHIM = "@AGENTS.md"
SETTINGS = Path(".claude/settings.json")
# Line budgets, HTML comments excluded. Lower a budget when a file shrinks; raising one is the
# owner's call (AGENTS.md hard rule 10).
ROOT_BUDGET = 130
FOLDER_BUDGET = 60
COMMANDS = ".claude/commands/"
BUDGETS = {COMMANDS: 40, ".claude/skills/": 300, ".claude/agents/": 150}
# The root sections whose every numbered rule must name what enforces it.
OWNED_SECTIONS = ("## Hard rules", "## Code standards")
SECTION = "## "
RULE = re.compile(r"^\d+\. ")
OWNER = re.compile(r"^\s*<!-- enforced-by: (.+?) -->\s*$")
MANUAL = "manual:"
PARTIAL = ";"
COMMENT = re.compile(r"<!--.*?-->", re.DOTALL)
FENCE = re.compile(r"```.*?```", re.DOTALL)
CODE_SPAN = re.compile(r"`[^`\n]*`")
IMPORT = re.compile(r"(?:^|\s)@[\w.~-]*/?[\w.-]+\.md\b")
SENTENCE_END = re.compile(r"(?<=[.:;])\s+")
WORD = re.compile(r"[a-z0-9_]+(?:[/.-][a-z0-9_]+)*")
# A heading, a list item or a blank line starts a new block, so they never glue sentences together.
BLOCK_START = re.compile(r"^(?:[-*] |\d+\. )")
HEADING = "#"
MIN_DUPLICATE_WORDS = 8
HOOK_PATH = re.compile(r'\$CLAUDE_PROJECT_DIR"?/([\w./-]+)')
COMMAND_KEY = "command"


@dataclass(frozen=True)
class Finding:
    """One breach: the file (relative to the root), the check's name and how to fix it."""

    path: str
    check: str
    message: str


def agent_files(root: Path) -> list[str]:
    """List the agent instruction files git would track.

    Args:
        root: Repository root.

    Returns:
        Paths relative to the root.
    """
    out = subprocess.run(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard"],
        capture_output=True,
        text=True,
        check=True,
        cwd=root,
    ).stdout.splitlines()
    names = (AGENTS, CLAUDE)
    dirs = tuple(BUDGETS)
    return sorted(
        p
        for p in out
        if p.rsplit("/", 1)[-1] in names or (p.startswith(dirs) and p.endswith(".md"))
    )


def budget_for(rel: str) -> int:
    """Return how many lines the model may see of the agent file at ``rel``."""
    if rel == AGENTS:
        return ROOT_BUDGET
    return next((n for folder, n in BUDGETS.items() if rel.startswith(folder)), FOLDER_BUDGET)


def model_lines(text: str) -> list[str]:
    """Return the non-blank lines of ``text`` that the model sees (HTML comments removed)."""
    return [line for line in COMMENT.sub("", text).splitlines() if line.strip()]


def check_shims(root: Path, files: list[str]) -> list[Finding]:
    """Every ``CLAUDE.md`` is the import shim of an ``AGENTS.md`` beside it, and the reverse.

    Args:
        root: Repository root.
        files: Agent files.

    Returns:
        Findings.
    """
    found: list[Finding] = []
    for rel in files:
        folder = rel.rpartition("/")[0]
        sibling = f"{folder}/" if folder else ""
        if rel.endswith(CLAUDE) and (root / rel).read_text(encoding="utf-8").strip() != SHIM:
            found.append(Finding(rel, "shim", f"must be exactly `{SHIM}`; put rules in AGENTS.md"))
        if rel.endswith(AGENTS) and f"{sibling}{CLAUDE}" not in files:
            msg = f"add `{sibling}{CLAUDE}` with `{SHIM}`, or Claude Code never loads it"
            found.append(Finding(rel, "shim", msg))
    return found


def check_owners(rel: str, lines: list[str], root: Path) -> list[Finding]:
    """Every numbered rule in an owned section names its enforcer, which exists.

    Args:
        rel: File relative to the root.
        lines: All lines of the file, comments kept.
        root: Repository root.

    Returns:
        Findings.
    """
    found: list[Finding] = []
    owned = False
    pending: int | None = None
    for number, line in enumerate([*lines, SECTION], 1):
        if line.startswith(SECTION):
            owned = line.startswith(OWNED_SECTIONS)
        starts_rule = owned and RULE.match(line) is not None
        if pending is not None and (starts_rule or line.startswith(SECTION)):
            msg = "rule has no `<!-- enforced-by: <path> | manual: <reason> -->` line"
            found.append(Finding(f"{rel}:{pending}", "owner", msg))
            pending = None
        if starts_rule:
            pending = number
        owner = OWNER.match(line)
        if owner and pending is not None:
            pending = None
            value = owner.group(1)
            listed = "" if value.startswith(MANUAL) else value.partition(PARTIAL)[0]
            paths = [p.strip() for p in listed.split(",") if p.strip()]
            for missing in (p for p in paths if not (root / p).exists()):
                found.append(Finding(f"{rel}:{number}", "owner", f"`{missing}` does not exist"))
    return found


def sentences(text: str) -> set[str]:
    """Split instruction text into normalized sentences long enough to count as a rule.

    Args:
        text: File content.

    Returns:
        Lowercase sentences of at least ``MIN_DUPLICATE_WORDS`` words.
    """
    blocks: list[list[str]] = [[]]
    for line in FENCE.sub("", COMMENT.sub("", text)).splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith(HEADING):
            blocks.append([])
        elif BLOCK_START.match(stripped):
            blocks.append([BLOCK_START.sub("", stripped)])
        else:
            blocks[-1].append(stripped)
    out = set()
    for block in blocks:
        for part in SENTENCE_END.split(" ".join(block)):
            words = WORD.findall(part.lower())
            if len(words) >= MIN_DUPLICATE_WORDS:
                out.add(" ".join(words))
    return out


def hook_commands(node: object) -> list[str]:
    """Collect every hook ``command`` string from parsed settings.

    Args:
        node: Parsed JSON (or a part of it).

    Returns:
        The command strings.
    """
    if isinstance(node, dict):
        found = [node[COMMAND_KEY]] if isinstance(node.get(COMMAND_KEY), str) else []
        return found + [c for value in node.values() for c in hook_commands(value)]
    if isinstance(node, list):
        return [c for item in node for c in hook_commands(item)]
    return []


def check_file(root: Path, rel: str, root_sentences: set[str]) -> list[Finding]:
    """Run the per-file checks: budget, imports, owners and duplicates.

    Args:
        root: Repository root.
        rel: File relative to the root.
        root_sentences: Sentences of the root ``AGENTS.md``.

    Returns:
        Findings.
    """
    text = (root / rel).read_text(encoding="utf-8")
    found: list[Finding] = []
    seen = len(model_lines(text))
    if seen > budget_for(rel):
        msg = f"{seen} lines > budget {budget_for(rel)}: move text to a rule, skill or check"
        found.append(Finding(rel, "budget", msg))
    if not rel.endswith(CLAUDE):
        prose = CODE_SPAN.sub("", FENCE.sub("", COMMENT.sub("", text)))
        found += [
            Finding(rel, "import", f"`{m.strip()}` loads every session; link it instead")
            for m in IMPORT.findall(prose)
        ]
    if rel == AGENTS:
        found += check_owners(rel, text.splitlines(), root)
    elif rel.endswith(".md") and not rel.endswith(CLAUDE):
        for copy in sorted(sentences(text) & root_sentences):
            found.append(Finding(rel, "duplicate", f"repeats root AGENTS.md: '{copy[:60]}...'"))
    return found


def check_repo(root: Path) -> list[Finding]:
    """Run every check on a repository.

    Args:
        root: Repository root.

    Returns:
        Findings, empty when clean.
    """
    files = agent_files(root)
    root_text = (root / AGENTS).read_text(encoding="utf-8") if AGENTS in files else ""
    found = check_shims(root, files)
    for rel in files:
        found += check_file(root, rel, sentences(root_text))
    listed = set(check_doc_refs.DOCS)
    found += [
        Finding(rel, "unchecked", "add it to DOCS in scripts/check_doc_refs.py")
        for rel in files
        if rel.endswith(AGENTS) and rel not in listed
    ]
    settings = root / SETTINGS
    if settings.is_file():
        commands = hook_commands(json.loads(settings.read_text(encoding="utf-8")))
        for script in (p for c in commands for p in HOOK_PATH.findall(c)):
            if not (root / script).is_file():
                found.append(Finding(str(SETTINGS), "hook", f"`{script}` does not exist"))
    return found


def main() -> int:
    """Print every finding, then the root size and how many rules a tool enforces.

    Returns:
        1 on any finding, else 0.
    """
    found = check_repo(ROOT)
    for f in found:
        print(f"{f.path}: {f.check}: {f.message}")
    text = (ROOT / AGENTS).read_text(encoding="utf-8")
    owners = [m.group(1) for m in map(OWNER.match, text.splitlines()) if m]
    manual = sum(o.startswith(MANUAL) for o in owners)
    partly = sum(PARTIAL in o and not o.startswith(MANUAL) for o in owners)
    rules = f"{len(owners) - manual - partly} enforced, {partly} partly, {manual} manual"
    size = len(model_lines(text))
    print(f"agent-config: {size} always-loaded lines; rules: {rules}; {len(found)} findings")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
