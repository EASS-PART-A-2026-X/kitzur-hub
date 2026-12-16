"""Fail when a doc names code that no longer exists.

Reads the inline code spans (text in backticks) of the docs agents and graders rely on and checks
that each code-looking name still appears in the source tree: snake_case names such as
``retry_or_fail()``, dotted names such as ``ctx.event(...)`` (last part), and
repository paths such as ``app/queue/`` or ``lib/guards.ts``.

A path is checked only when its first folder exists in the repository (so ``vendor/model`` or a
MIME type is prose), and never under a ``private/`` or ``data/`` folder (gitignored by design).
Names are looked up in code only, never in ``docs/`` (a progress note is not code).
``docs/plan.md`` describes future files, so only its names are checked, not its paths. Prose,
commands, values with spaces and names listed in ``ALLOWED`` are skipped. Run:
``python3 scripts/check_doc_refs.py [docs...]``.
"""

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = (
    "README.md",
    "AGENTS.md",
    "docs/api.md",
    "docs/development.md",
    "docs/guards.md",
    "docs/runbook.md",
    "evals/README.md",
    "backend/AGENTS.md",
    "frontend/AGENTS.md",
    "ai-service/AGENTS.md",
    "backend/README.md",
    "frontend/README.md",
    "ai-service/README.md",
    "docs/plan.md",
)
CODE_SUFFIXES = (".py", ".ts", ".tsx", ".mjs", ".json", ".toml", ".yml", ".yaml", ".css", ".sh")
SPAN = re.compile(r"`([^`\n]+)`")
SNAKE = re.compile(r"^[A-Za-z_][A-Za-z0-9]*_[A-Za-z0-9_]+$")
CALL_SUFFIX = re.compile(r"\(.*\)$")
PATH = re.compile(r"^[\w.-]+(?:/[\w.\[\]-]+)+/?$")
# Names a doc may use that are not in our code: environment variables of other tools, HTTP fields.
ALLOWED = frozenset({"UV_PROJECT_ENVIRONMENT", "node_modules", "core.hooksPath", "docs/guide.html"})
# Gitignored by design: real course files and runtime databases.
UNTRACKED_PARTS = frozenset({"private", "data"})
NAMES_ONLY_DOCS = frozenset({"docs/plan.md"})
DOCS_FOLDER = "docs"
SELF = frozenset({"check_doc_refs.py", "test_check_doc_refs.py"})
SEP = "/"
SPACE = " "


def repo_files() -> list[Path]:
    """List tracked and untracked (not ignored) files.

    Returns:
        Absolute paths.
    """
    out = subprocess.run(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard"],
        capture_output=True,
        text=True,
        check=True,
        cwd=ROOT,
    ).stdout
    return [ROOT / line for line in out.splitlines() if line]


def names_in(span: str, folders: set[str], with_paths: bool) -> list[str]:
    """Pick the code names one backtick span refers to.

    Args:
        span: Text between backticks.
        folders: Every folder name in the repository.
        with_paths: Whether repository paths are checked in this doc.

    Returns:
        Names to look up (empty for prose, commands and literals).
    """
    text = CALL_SUFFIX.sub("", span.strip())
    if SPACE in text or text in ALLOWED:
        return []
    if PATH.match(text):
        first = text.split(SEP, 1)[0]
        checked = (
            with_paths and first in folders and not UNTRACKED_PARTS.intersection(text.split(SEP))
        )
        return [text.rstrip(SEP)] if checked else []
    last = text.rsplit(".", 1)[-1]
    return [last] if SNAKE.match(last) and last not in ALLOWED else []


def exists(name: str, corpus: str, paths: set[str]) -> bool:
    """Return True when a name is a known path suffix or appears in the code.

    Args:
        name: Identifier or path.
        corpus: All code text joined.
        paths: Every repository path and folder, relative to the root.

    Returns:
        Whether the docs reference is still valid.
    """
    if SEP in name:
        return any(path == name or path.endswith(SEP + name) for path in paths)
    return re.search(rf"\b{re.escape(name)}\b", corpus) is not None


def main(argv: list[str] | None = None) -> int:
    """Print each stale reference.

    Args:
        argv: Docs to check, relative to the root; ``DOCS`` when empty.

    Returns:
        1 if any reference is stale, else 0.
    """
    docs = (argv if argv is not None else sys.argv[1:]) or list(DOCS)
    files = repo_files()
    # Neither this checker, its test, nor the docs folder is evidence that a name exists in code.
    code = [
        path
        for path in files
        if path.suffix in CODE_SUFFIXES
        and path.name not in SELF
        and path.relative_to(ROOT).parts[0] != DOCS_FOLDER
    ]
    corpus = "\n".join(path.read_text(encoding="utf-8", errors="ignore") for path in code)
    paths: set[str] = set()
    for path in files:
        rel = path.relative_to(ROOT)
        paths.add(str(rel))
        paths.update(str(parent) for parent in list(rel.parents)[:-1])  # drop "."
    folders = {part for path in paths for part in Path(path).parts[:-1]}
    stale = 0
    for doc in docs:
        source = ROOT / doc
        if not source.is_file():
            continue
        for number, line in enumerate(source.read_text(encoding="utf-8").splitlines(), start=1):
            for span in SPAN.findall(line):
                for name in names_in(span, folders, doc not in NAMES_ONLY_DOCS):
                    if not exists(name, corpus, paths):
                        print(f"{doc}:{number}: `{span}` names `{name}`, which is not in the code")
                        stale += 1
    return 1 if stale else 0


if __name__ == "__main__":
    sys.exit(main())
