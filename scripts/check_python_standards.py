"""Fail on Python code-standard breaches that no Ruff rule covers.

Checks application code only (``backend/app``, ``ai-service/app``, ``contracts/kitzur_contracts``):

- ``inline-message`` (Code standard 10): a raised exception gets its text from a string literal or
  f-string, directly, through a keyword such as ``detail=``, or through a local variable that holds
  one (the ``msg = "..."; raise X(msg)`` form Ruff's EM101 suggests). Texts live in the service's
  ``messages`` module.
- ``untyped-dict`` (Code standard 4): ``dict[str, object]`` or ``Mapping[str, object]`` in a public
  function signature or a class field. ``typing.Any`` itself is banned by Ruff ``TID251``.
- ``unbounded-float``: any ``float`` field on a Pydantic ``BaseModel`` or ``SQLModel`` schema (or
  a local subclass of one) or ``Annotated`` alias must reject ``NaN`` and ``Inf`` via
  ``Field(..., allow_inf_nan=False)`` or ``FiniteFloat``.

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
BASE_MODELS = frozenset({"BaseModel", "SQLModel"})
ANNOTATED = "Annotated"
FLOAT_NAME = "float"
FIELD_NAME = "Field"
ALLOW_INF_NAN = "allow_inf_nan"
UNION_CONTAINERS = frozenset({"Optional", "Union"})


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


def _name_of(node: ast.AST) -> str:
    """Return the identifier or attribute name of an AST expression."""
    return node.attr if isinstance(node, ast.Attribute) else getattr(node, "id", "")


def _is_text_literal(node: ast.AST) -> bool:
    """Return True for a non-empty string literal, an f-string, or ``+``/``%`` built on one."""
    if isinstance(node, ast.JoinedStr):
        return True
    if isinstance(node, ast.Constant):
        return isinstance(node.value, str) and bool(node.value)
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add | ast.Mod):
        return _is_text_literal(node.left) or _is_text_literal(node.right)
    return False


def _text_names(scope: ast.AST) -> set[str]:
    """Names a scope's own statements assign a string literal or f-string to."""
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
    """Find raised exceptions whose text is written at the raise site."""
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
        if _name_of(node.value) not in LOOSE_CONTAINERS or not isinstance(node.slice, ast.Tuple):
            continue
        if _name_of(node.slice.elts[-1]) in LOOSE_VALUES:
            return True
    return False


def untyped_dicts(path: Path, tree: ast.Module) -> list[Finding]:
    """Find loose dict types on a module boundary: public signatures and class fields."""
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


def _has_finite_field(node: ast.AST | None) -> bool:
    """Return True when ``node`` contains ``Field(..., allow_inf_nan=False)``."""
    if node is None:
        return False
    for call in ast.walk(node):
        if not isinstance(call, ast.Call) or _name_of(call.func) != FIELD_NAME:
            continue
        if any(
            kw.arg == ALLOW_INF_NAN
            and isinstance(kw.value, ast.Constant)
            and kw.value.value is False
            for kw in call.keywords
        ):
            return True
    return False


def _is_scalar_float(node: ast.expr) -> bool:
    """Return True for ``float``, ``float | None`` or ``Optional[float]``."""
    if isinstance(node, ast.Name):
        return node.id == FLOAT_NAME
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.BitOr):
        return _is_scalar_float(node.left) or _is_scalar_float(node.right)
    if isinstance(node, ast.Subscript) and _name_of(node.value) in UNION_CONTAINERS:
        elts = node.slice.elts if isinstance(node.slice, ast.Tuple) else [node.slice]
        return any(_is_scalar_float(e) for e in elts)
    return False


def _slice_elts(node: ast.Subscript) -> list[ast.expr]:
    """Return the element expressions of a subscript slice."""
    return list(node.slice.elts) if isinstance(node.slice, ast.Tuple) else [node.slice]


def _has_unbounded_float(annotation: ast.expr, value: ast.expr | None) -> bool:
    """Return True when ``annotation`` contains a ``float`` lacking ``allow_inf_nan=False``."""
    if isinstance(annotation, ast.Name):
        return annotation.id == FLOAT_NAME and not _has_finite_field(value)
    if isinstance(annotation, ast.BinOp) and isinstance(annotation.op, ast.BitOr):
        return _has_unbounded_float(annotation.left, value) or _has_unbounded_float(
            annotation.right, value
        )
    if not isinstance(annotation, ast.Subscript):
        return False
    origin, elts = _name_of(annotation.value), _slice_elts(annotation)
    if origin == ANNOTATED and elts:
        inner, meta = elts[0], elts[1:]
        if _is_scalar_float(inner) and any(_has_finite_field(m) for m in meta):
            return False
        return _has_unbounded_float(inner, value if _is_scalar_float(inner) else None)
    passed = value if origin in UNION_CONTAINERS else None
    return any(_has_unbounded_float(e, passed) for e in elts)


def unbounded_floats(path: Path, tree: ast.Module) -> list[Finding]:
    """Find ``float`` fields on ``BaseModel``/``SQLModel`` or ``Annotated`` aliases lacking guards.

    Args:
        path: File being checked.
        tree: Its parsed module.

    Returns:
        One finding per offending field or alias.
    """
    found: list[Finding] = []
    model_names = set(BASE_MODELS)
    for node in tree.body:
        if isinstance(node, ast.ClassDef) and any(_name_of(b) in model_names for b in node.bases):
            model_names.add(node.name)
            for item in node.body:
                if isinstance(item, ast.AnnAssign) and _has_unbounded_float(
                    item.annotation, item.value
                ):
                    found.append(
                        Finding(path, item.lineno, "unbounded-float", f"{node.name} field")
                    )
        elif isinstance(node, ast.Assign | ast.TypeAlias):
            expr = node.value
            if (
                isinstance(expr, ast.Subscript)
                and _name_of(expr.value) == ANNOTATED
                and _has_unbounded_float(expr, None)
            ):
                found.append(Finding(path, node.lineno, "unbounded-float", "Annotated float alias"))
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
    found = untyped_dicts(path, tree) + unbounded_floats(path, tree)
    if path.name not in TEXT_MODULES:
        found += inline_messages(path, tree)
    lines = source.splitlines()
    return [f for f in found if not _opted_out(lines, f)]


def _opted_out(lines: list[str], finding: Finding) -> bool:
    """Return True when the finding's line, or the line above it, opts out of its check."""
    marker = f"{OPT_OUT} {finding.check}"
    above = lines[finding.line - 2] if finding.line > 1 else ""
    return marker in lines[finding.line - 1] or above.strip().startswith(marker)


def python_files(roots: list[Path]) -> list[Path]:
    """List the ``.py`` files under the given roots."""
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
