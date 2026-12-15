"""One source of truth across services (Code standard 3): no enum or constant copied by hand.

The backend, the AI service and the contracts package are scanned as source, so a copy fails
here even when both sides still hold the same value today.
"""

import ast
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
# Each service's application package; a name shared between two of them is a contract.
SERVICE_DIRS = {
    "backend": ROOT / "backend" / "app",
    "ai-service": ROOT / "ai-service" / "app",
    "contracts": ROOT / "contracts" / "kitzur_contracts",
}
VENV = ".venv"
STR_ENUM = "StrEnum"

type Places = dict[str, list[str]]


def _modules() -> list[tuple[str, Path, ast.Module]]:
    """Parse every application module as ``(service, path, tree)``."""
    return [
        (service, path, ast.parse(path.read_text()))
        for service, folder in SERVICE_DIRS.items()
        for path in sorted(folder.rglob("*.py"))
        if VENV not in path.parts
    ]


def _where(service: str, path: Path) -> str:
    """Name a module for a failure message."""
    return f"{service}:{path.relative_to(ROOT)}"


def _str_enums() -> tuple[Places, Places]:
    """Map each StrEnum name, and each StrEnum's set of values, to where it is defined."""
    by_name: Places = defaultdict(list)
    by_values: Places = defaultdict(list)
    for service, path, tree in _modules():
        for node in tree.body:
            if not isinstance(node, ast.ClassDef):
                continue
            if not any(isinstance(base, ast.Name) and base.id == STR_ENUM for base in node.bases):
                continue
            by_name[node.name].append(_where(service, path))
            values = sorted(
                str(item.value.value)
                for item in node.body
                if isinstance(item, ast.Assign) and isinstance(item.value, ast.Constant)
            )
            by_values[repr(values)].append(f"{_where(service, path)}.{node.name}")
    return by_name, by_values


def _constants() -> dict[tuple[str, str], dict[str, str]]:
    """Map each ``(UPPER_NAME, literal value)`` to the services that define it, one place each."""
    found: dict[tuple[str, str], dict[str, str]] = defaultdict(dict)
    for service, path, tree in _modules():
        for node in tree.body:
            if isinstance(node, ast.Assign):
                names = [target.id for target in node.targets if isinstance(target, ast.Name)]
            elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
                names = [node.target.id]
            else:
                continue
            if not isinstance(node.value, ast.Constant):
                continue
            for name in names:
                if name.isupper():
                    found[(name, repr(node.value.value))][service] = _where(service, path)
    return found


def _repeated(places: Places) -> Places:
    """Keep only the entries defined in more than one place."""
    return {key: where for key, where in places.items() if len(where) > 1}


def test_str_enum_names_are_defined_once() -> None:
    """A StrEnum is defined in one module and imported everywhere else."""
    by_name, _ = _str_enums()
    assert _repeated(by_name) == {}


def test_str_enum_values_are_defined_once() -> None:
    """Two StrEnums with the same values are one enum copied under another name."""
    _, by_values = _str_enums()
    assert _repeated(by_values) == {}


def test_constants_are_not_copied_between_services() -> None:
    """A constant with the same name and value in two services is a hand copy of one contract.

    Same name with a different value stays allowed: the solvers' own input limits are larger
    than the contract's on purpose, for example.
    """
    copies = {
        f"{name} = {value}": sorted(places.values())
        for (name, value), places in _constants().items()
        if len(places) > 1
    }
    assert copies == {}


def test_scan_finds_the_known_single_sources() -> None:
    """Guard the scan itself: it sees the contracts' enums and limits it must compare against."""
    by_name, _ = _str_enums()
    assert "SolverKind" in by_name
    assert ("MAX_STIMULI", "8") in _constants()
