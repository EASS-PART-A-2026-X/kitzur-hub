"""The three Python projects lint with the same Ruff rules."""

import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PROJECTS = ("backend", "ai-service", "contracts")
# Rules only the backend ignores, each with its reason in backend/pyproject.toml.
BACKEND_ONLY_IGNORES = {"UP037"}
# The R4 gates: magic numbers, argument count, complexity, assert, commented-out code.
GATES = {"PLR2004", "PLR0913", "C901", "S101", "ERA"}
TEST_EXEMPT = {"PLR2004", "S101", "C901"}
MAX_COMPLEXITY = 10


def lint_config(project: str) -> dict:
    """Read a project's ``[tool.ruff.lint]`` table.

    Args:
        project: Folder name of the project.

    Returns:
        The lint table.
    """
    with (ROOT / project / "pyproject.toml").open("rb") as file:
        return tomllib.load(file)["tool"]["ruff"]["lint"]


def test_rule_sets_match() -> None:
    """Every project selects and ignores the same rules and exempts tests the same way."""
    configs = {project: lint_config(project) for project in PROJECTS}
    selects = {project: set(config["select"]) for project, config in configs.items()}
    ignores = {
        project: set(config["ignore"]) - (BACKEND_ONLY_IGNORES if project == "backend" else set())
        for project, config in configs.items()
    }
    test_ignores = {
        project: set(config["per-file-ignores"]["tests/**"]) for project, config in configs.items()
    }
    assert len({frozenset(s) for s in selects.values()}) == 1, selects
    assert len({frozenset(s) for s in ignores.values()}) == 1, ignores
    assert all(test == TEST_EXEMPT for test in test_ignores.values()), test_ignores
    assert all(GATES <= select for select in selects.values()), selects
    assert all(config["mccabe"]["max-complexity"] == MAX_COMPLEXITY for config in configs.values())
