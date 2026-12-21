"""Print a short map of a folder or the symbols of a file, so an agent reads only what it needs.

Reading a 250-line module to find one function costs about 3,000 tokens; its outline costs a
few hundred and gives the line range to read. Two modes:

    python3 scripts/outline.py backend/app/queue           a line per file: size, first doc line
    python3 scripts/outline.py backend/app/queue/lease.py  a line per symbol: range, signature, doc

Folders list tracked files only and skip what ``.ignore`` keeps out of code search (generated
API types, lockfiles, recordings, seed transcripts). Python symbols come from ``ast`` (classes,
their methods, functions, module constants); TypeScript symbols are the top-level declarations
(``function``, ``const``, ``class``, ``interface``, ``type``, ``enum``), each with the first
line of its JSDoc. Then read just that range: ``sed -n '40,72p' <file>``.
"""

import ast
import fnmatch
import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
IGNORE_FILE = ROOT / ".ignore"
COMMENT = "#"
# One outline line stays readable in a terminal and cheap in a model's context.
LINE_CHARS = 140
PY = ".py"
TS = (".ts", ".tsx", ".js", ".mjs")
MD = ".md"
TS_DECL = re.compile(
    r"^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?"
    r"(function\*?|const|let|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)"
)
JSDOC_START = "/**"
JSDOC_END = "*/"
JSDOC_LINE = re.compile(r"^\s*/?\*+/?\s?")
HEADING = re.compile(r"^#+\s+")
USAGE = 2
NOT_FOUND = 1


@dataclass(frozen=True)
class Symbol:
    """One declaration: where it starts and ends, how it reads, and its first doc line."""

    start: int
    end: int
    label: str
    doc: str


def ignored_patterns() -> list[str]:
    """Return the ``.ignore`` patterns, so the outline and code search skip the same files."""
    if not IGNORE_FILE.is_file():
        return []
    lines = IGNORE_FILE.read_text(encoding="utf-8").splitlines()
    return [line.strip() for line in lines if line.strip() and not line.startswith(COMMENT)]


def is_ignored(rel: str, patterns: list[str]) -> bool:
    """Return True when a ``.ignore`` pattern covers the repository path ``rel``.

    Args:
        rel: Path relative to the repository root.
        patterns: Lines of ``.ignore``; a trailing ``/`` names a folder and all it holds.

    Returns:
        Whether code search leaves the file out.
    """
    for pattern in patterns:
        if pattern.endswith("/"):
            if rel.startswith(pattern.lstrip("/")) or f"/{pattern}" in f"/{rel}":
                return True
        elif fnmatch.fnmatch(rel, pattern.removeprefix("**/")) or fnmatch.fnmatch(rel, pattern):
            return True
    return False


def first_line(text: str | None) -> str:
    """Return the first non-blank line of a docstring or comment, stripped."""
    for line in (text or "").splitlines():
        if line.strip():
            return line.strip()
    return ""


def python_symbols(source: str) -> list[Symbol]:
    """List the classes, methods, functions and constants of a Python module.

    Args:
        source: The module's text.

    Returns:
        Symbols in file order; methods are indented under their class.
    """
    tree = ast.parse(source)
    found: list[Symbol] = []

    def visit(nodes: list[ast.stmt], indent: str) -> None:
        """Add the symbols among ``nodes``, recursing into class bodies."""
        for node in nodes:
            end = node.end_lineno or node.lineno
            if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
                prefix = "async def" if isinstance(node, ast.AsyncFunctionDef) else "def"
                returns = f" -> {ast.unparse(node.returns)}" if node.returns else ""
                label = f"{indent}{prefix} {node.name}({ast.unparse(node.args)}){returns}"
                found.append(Symbol(node.lineno, end, label, first_line(ast.get_docstring(node))))
            elif isinstance(node, ast.ClassDef):
                bases = ", ".join(ast.unparse(base) for base in node.bases)
                label = f"{indent}class {node.name}" + (f"({bases})" if bases else "")
                found.append(Symbol(node.lineno, end, label, first_line(ast.get_docstring(node))))
                visit(node.body, indent + "  ")
            elif not indent and isinstance(node, ast.Assign | ast.AnnAssign):
                targets = node.targets if isinstance(node, ast.Assign) else [node.target]
                names = [t.id for t in targets if isinstance(t, ast.Name) and t.id.isupper()]
                if names:
                    found.append(Symbol(node.lineno, end, ", ".join(names), ""))

    visit(tree.body, "")
    return found


def jsdoc_before(lines: list[str], index: int) -> str:
    """Return the first line of the JSDoc block that ends right above ``lines[index]``."""
    end = index - 1
    while end >= 0 and not lines[end].strip():
        end -= 1
    if end < 0 or not lines[end].strip().endswith(JSDOC_END):
        return ""
    start = end
    while start > 0 and JSDOC_START not in lines[start]:
        start -= 1
    if JSDOC_START not in lines[start]:
        return ""
    body = [JSDOC_LINE.sub("", line).rstrip("*/ ").strip() for line in lines[start : end + 1]]
    return first_line("\n".join(body))


def typescript_symbols(source: str) -> list[Symbol]:
    """List the top-level declarations of a TypeScript or JavaScript file.

    Args:
        source: The file's text.

    Returns:
        Symbols in file order; each ends where the next one's JSDoc or declaration starts.
    """
    lines = source.splitlines()
    starts: list[tuple[int, str, str]] = []
    for index, line in enumerate(lines):
        match = TS_DECL.match(line)
        if match:
            starts.append((index, f"{match.group(1)} {match.group(2)}", jsdoc_before(lines, index)))
    found: list[Symbol] = []
    for position, (index, label, doc) in enumerate(starts):
        end = starts[position + 1][0] if position + 1 < len(starts) else len(lines)
        while end - 1 > index and not lines[end - 1].strip().startswith(("}", ")", "]")):
            if not lines[end - 1].strip() or lines[end - 1].lstrip().startswith(("/*", "*", "//")):
                end -= 1
            else:
                break
        found.append(Symbol(index + 1, max(end, index + 1), label, doc))
    return found


def file_summary(path: Path) -> str:
    """Return a file's first doc line: module docstring, leading JSDoc or first heading."""
    text = path.read_text(encoding="utf-8", errors="replace")
    if path.suffix == PY:
        try:
            return first_line(ast.get_docstring(ast.parse(text)))
        except SyntaxError:
            return ""
    if path.suffix in TS:
        lines = text.splitlines()
        if lines and JSDOC_START in lines[0]:
            end = next((i for i, line in enumerate(lines) if JSDOC_END in line), 0)
            body = [JSDOC_LINE.sub("", line).rstrip("*/ ").strip() for line in lines[: end + 1]]
            return first_line("\n".join(body))
        return ""
    if path.suffix == MD:
        return next(
            (HEADING.sub("", line) for line in text.splitlines() if HEADING.match(line)), ""
        )
    return ""


def cut(line: str) -> str:
    """Shorten one output line to ``LINE_CHARS``."""
    return line if len(line) <= LINE_CHARS else line[: LINE_CHARS - 3] + "..."


def outline_folder(rel: str) -> list[str]:
    """Return one line per tracked, searchable file under the folder ``rel``."""
    listed = subprocess.run(
        ["git", "ls-files", "--", rel], cwd=ROOT, capture_output=True, text=True, check=True
    ).stdout.splitlines()
    patterns = ignored_patterns()
    out: list[str] = []
    for name in listed:
        path = ROOT / name
        if is_ignored(name, patterns) or not path.is_file():
            continue
        try:
            count = len(path.read_text(encoding="utf-8").splitlines())
        except UnicodeDecodeError:
            continue
        summary = file_summary(path)
        out.append(cut(f"{name} ({count}): {summary}" if summary else f"{name} ({count})"))
    return out


def outline_file(path: Path) -> list[str]:
    """Return one line per symbol of a Python or TypeScript file."""
    source = path.read_text(encoding="utf-8")
    symbols = python_symbols(source) if path.suffix == PY else typescript_symbols(source)
    out = [f"{path.relative_to(ROOT).as_posix()} ({len(source.splitlines())} lines)"]
    for symbol in symbols:
        span = f"{symbol.start}-{symbol.end}" if symbol.end > symbol.start else f"{symbol.start}"
        out.append(cut(f"{span:>9}  {symbol.label}" + (f"  : {symbol.doc}" if symbol.doc else "")))
    return out


def main(argv: list[str]) -> int:
    """Print the outline of each folder or file named on the command line.

    Args:
        argv: Paths relative to the repository root or the current folder.

    Returns:
        0, 1 when a path does not exist, 2 on a usage error.
    """
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return USAGE if not argv else 0
    status = 0
    for arg in argv:
        path = Path(arg).resolve()
        if not path.exists() or not path.is_relative_to(ROOT):
            print(f"{arg}: no such file or folder in the repository", file=sys.stderr)
            status = NOT_FOUND
            continue
        rel = path.relative_to(ROOT).as_posix()
        if path.is_dir():
            lines = outline_folder(rel)
        elif path.suffix == PY or path.suffix in TS:
            lines = outline_file(path)
        else:
            lines = outline_folder(rel)
        print("\n".join(lines))
    return status


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
