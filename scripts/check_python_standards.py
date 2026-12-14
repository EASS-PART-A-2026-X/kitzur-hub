"""Fail on Python code-standard breaches that no Ruff rule covers.

Checks application code only (``backend/app``, ``ai-service/app``, ``contracts/kitzur_contracts``):

- ``inline-message`` (Code standard 10): a raised exception gets its text from a string literal or
  f-string, directly, through a keyword such as ``detail=``, or through a local variable that holds
  one (the ``msg = "..."; raise X(msg)`` form Ruff's EM101 suggests). Texts live in the service's
  ``messages`` module.
- ``untyped-dict`` (Code standard 4): ``dict[str, object]`` or ``Mapping[str, object]`` in a public
  function signature or a class field. ``typing.Any`` itself is banned by Ruff ``TID251``.

Run: ``python3 scripts/check_python_standards.py [paths...]``. A line may opt out with
``# standards: allow <check> - <reason>``, on it or on the line above; every opt-out counts toward
the suppression budget in ``scripts/check_suppressions.py``.
"""

import ast
import sys
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_DIRS = ("backend/app", "ai-service/app", "contracts/kitzur_contracts")
# The modules whose job is to hold texts: a literal there is the definition, not a breach.
TEXT_MODULES = frozenset({"messages.py", "prompts.py"})
OPT_OUT = "# standards: allow"
VENV = ".venv"
LOOSE_CONTAINERS = frozenset({"dict", "Dict", "Mapping", "MutableMapping"})
LOOSE_VALUES = frozenset({"object", "Any"})


@dataclass(frozen=True)
class Finding:
    """One breach at a source line."""

    path: Path
    line: int
    check: str
    detail: str

    def __str__(self) -> str:
        """Format as ``path:line: check: detail``."""
        return f"{self.path}:{self.line}: {self.check}: {self.detail}"


def _is_text_literal(node: ast.AST) -> bool:
    """Return True for a non-empty string literal, an f-string, or ``+``/``%`` built on one.

    Only the argument itself counts: ``messages.X.format(sep=", ")`` is a template from the
    messages module, so literals nested inside a call are not the message text.
    """
    if isinstance(node, ast.JoinedStr):
        return True
    if isinstance(node, ast.Constant):
        return isinstance(node.value, str) and bool(node.value)
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add | ast.Mod):
        return _is_text_literal(node.left) or _is_text_literal(node.right)
    return False


def _text_names(scope: ast.AST) -> set[str]:
    """Names a scope's own statements assign a string literal or f-string to.

    Args:
        scope: A module or a function.

    Returns:
        The assigned names (nested functions are their own scope).
    """
    body = (
        scope.body if isinstance(scope, ast.Module | ast.FunctionDef | ast.AsyncFunctionDef) else []
    )
    names: set[str] = set()
    for statement in body:
        for node in ast.walk(statement):
            if isinstance(node, ast.Assign) and _is_text_literal(node.value):
                names.update(t.id for t in node.targets if isinstance(t, ast.Name))
            elif (
                isinstance(node, ast.AnnAssign)
                and node.value is not None
                and isinstance(node.target, ast.Name)
                and _is_text_literal(node.value)
            ):
                names.add(node.target.id)
    return names


def _scopes(tree: ast.Module) -> Iterator[ast.AST]:
    """Yield the module and every function, so a variable is resolved in its own scope."""
    yield tree
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
            yield node


def inline_messages(path: Path, tree: ast.Module) -> list[Finding]:
    """Find raised exceptions whose text is written at the raise site.

    Args:
        path: File being checked (for the report).
        tree: Its parsed module.

    Returns:
        One finding per offending ``raise``.
    """
    module_texts = _text_names(tree)
    seen: set[int] = set()
    found: list[Finding] = []
    for scope in _scopes(tree):
        local_texts = _text_names(scope) if scope is not tree else set()
        for node in ast.walk(scope):
            if not isinstance(node, ast.Raise) or not isinstance(node.exc, ast.Call):
                continue
            if node.lineno in seen:
                continue
            args = [*node.exc.args, *(kw.value for kw in node.exc.keywords)]
            names = {arg.id for arg in args if isinstance(arg, ast.Name)}
            if any(_is_text_literal(arg) for arg in args):
                how = "a string literal at the raise"
            elif names & local_texts:
                how = "a local variable holding a literal"
            elif names & module_texts:
                how = "a constant defined outside the messages module"
            else:
                continue
            seen.add(node.lineno)
            found.append(Finding(path, node.lineno, "inline-message", f"text comes from {how}"))
    return found


def _is_loose_dict(annotation: ast.expr | None) -> bool:
    """Return True for ``dict[str, object]``-like annotations (also inside unions)."""
    if annotation is None:
        return False
    for node in ast.walk(annotation):
        if not isinstance(node, ast.Subscript):
            continue
        container = node.value
        name = (
            container.attr if isinstance(container, ast.Attribute) else getattr(container, "id", "")
        )
        if name not in LOOSE_CONTAINERS or not isinstance(node.slice, ast.Tuple):
            continue
        value = node.slice.elts[-1]
        value_name = value.attr if isinstance(value, ast.Attribute) else getattr(value, "id", "")
        if value_name in LOOSE_VALUES:
            return True
    return False


def untyped_dicts(path: Path, tree: ast.Module) -> list[Finding]:
    """Find loose dict types on a module boundary: public signatures and class fields.

    Args:
        path: File being checked.
        tree: Its parsed module.

    Returns:
        One finding per offending annotation.
    """
    found: list[Finding] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef) and not node.name.startswith(
            "_"
        ):
            every = [*node.args.posonlyargs, *node.args.args, *node.args.kwonlyargs]
            annotations = [arg.annotation for arg in every] + [node.returns]
            if any(_is_loose_dict(a) for a in annotations):
                found.append(Finding(path, node.lineno, "untyped-dict", f"{node.name}()"))
        elif isinstance(node, ast.ClassDef):
            for item in node.body:
                if isinstance(item, ast.AnnAssign) and _is_loose_dict(item.annotation):
                    found.append(Finding(path, item.lineno, "untyped-dict", f"{node.name} field"))
    return found


def check_file(path: Path) -> list[Finding]:
    """Run every check on one file, dropping lines that carry an opt-out comment.

    Args:
        path: Python file.

    Returns:
        Its findings.
    """
    source = path.read_text(encoding="utf-8")
    tree = ast.parse(source, filename=str(path))
    found = untyped_dicts(path, tree)
    if path.name not in TEXT_MODULES:
        found += inline_messages(path, tree)
    lines = source.splitlines()
    return [f for f in found if not _opted_out(lines, f)]


def _opted_out(lines: list[str], finding: Finding) -> bool:
    """Return True when the finding's line, or the line above it, opts out of its check.

    The line above is allowed because a reason rarely fits after a raise within the line limit.
    """
    marker = f"{OPT_OUT} {finding.check}"
    above = lines[finding.line - 2] if finding.line > 1 else ""
    return marker in lines[finding.line - 1] or above.strip().startswith(marker)


def python_files(roots: list[Path]) -> list[Path]:
    """List the ``.py`` files under the given roots.

    Args:
        roots: Folders or files.

    Returns:
        Sorted paths.
    """
    files: list[Path] = []
    for root in roots:
        files.extend([root] if root.is_file() else root.rglob("*.py"))
    return sorted(p for p in files if VENV not in p.parts)


def main(argv: list[str] | None = None) -> int:
    """Print every finding.

    Args:
        argv: Paths to check; the three app folders when empty.

    Returns:
        1 if anything was found, else 0.
    """
    args = argv if argv is not None else sys.argv[1:]
    roots = [Path(a) for a in args] or [ROOT / d for d in APP_DIRS]
    findings = [f for path in python_files(roots) for f in check_file(path)]
    for finding in findings:
        print(finding)
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
