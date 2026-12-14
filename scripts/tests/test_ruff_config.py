"""Every Python code base in the repo lints with the same Ruff rules."""

import tomllib
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
# Each project and where its Ruff settings live; the repo scripts use a plain ruff.toml.
CONFIGS = {
    "backend": ("pyproject.toml", ("tool", "ruff", "lint")),
    "ai-service": ("pyproject.toml", ("tool", "ruff", "lint")),
    "contracts": ("pyproject.toml", ("tool", "ruff", "lint")),
    "scripts": ("ruff.toml", ("lint",)),
}
# Rules only the backend ignores, each with its reason in backend/pyproject.toml.
BACKEND_ONLY_IGNORES = frozenset({"UP037"})
# The R4 gates: magic numbers, argument count, complexity, assert, commented-out code.
GATES = frozenset({"PLR2004", "PLR0913", "C901", "S101", "ERA"})
TEST_EXEMPT = frozenset({"PLR2004", "S101", "C901"})
MAX_COMPLEXITY = 10


@dataclass(frozen=True)
class LintRules:
    """The parts of a Ruff lint config that must match across projects."""

    select: frozenset[str]
    ignore: frozenset[str]
    test_ignores: frozenset[str]
    max_complexity: int


def lint_rules(project: str) -> LintRules:
    """Read a project's Ruff lint settings.

    Args:
        project: Folder name of the project.

    Returns:
        Its select, ignore, test ignores and complexity limit.
    """
    file_name, keys = CONFIGS[project]
    with (ROOT / project / file_name).open("rb") as file:
        table = tomllib.load(file)
    for key in keys:
        table = table[key]
    ignore = frozenset(table["ignore"])
    if project == "backend":
        ignore -= BACKEND_ONLY_IGNORES
    return LintRules(
        select=frozenset(table["select"]),
        ignore=ignore,
        test_ignores=frozenset(table["per-file-ignores"]["tests/**"]),
        max_complexity=table["mccabe"]["max-complexity"],
    )


def test_rule_sets_match() -> None:
    """Every project selects and ignores the same rules and exempts tests the same way."""
    rules = {project: lint_rules(project) for project in CONFIGS}
    first = rules["backend"]
    for project, project_rules in rules.items():
        assert project_rules == first, project
    assert first.test_ignores == TEST_EXEMPT
    assert first.select >= GATES
    assert first.max_complexity == MAX_COMPLEXITY
