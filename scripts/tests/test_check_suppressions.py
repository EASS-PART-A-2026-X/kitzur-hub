"""Tests for the suppression checker."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import check_suppressions as checker


@pytest.mark.parametrize(
    "line",
    [
        "x = 1  # noqa: TID251 - SQLAlchemy passes raw JSON",
        "// biome-ignore lint/correctness/useExhaustiveDependencies: only reset on open",
        "x = f()  # type: ignore[assignment] - stub is wrong upstream",
        "def f(d: dict[str, object]):  # standards: allow untyped-dict - SQLAlchemy API shape",
    ],
)
def test_reasoned_suppression_passes(line: str) -> None:
    """A suppression that names its rule and says why is accepted (and counted)."""
    assert checker.problems_in_line(line) == (True, None)


@pytest.mark.parametrize(
    "line",
    [
        "x = 1  # noqa",
        "# ruff: noqa",
        "# ruff: noqa: E501",
        "# flake8: noqa",
        "x = 1  # noqa: E501",
        "// biome-ignore lint/style/noMagicNumbers: ok",
        "// biome-ignore lint/style/noMagicNumbers",
        "// @ts-expect-error",
        "x = f()  # type: ignore",
    ],
)
def test_unreasoned_suppression_fails(line: str) -> None:
    """A blanket or reasonless suppression is a problem."""
    found, problem = checker.problems_in_line(line)
    assert found
    assert problem is not None


def test_plain_line_is_not_a_suppression() -> None:
    """Ordinary code is neither counted nor flagged."""
    assert checker.problems_in_line("total = price * count") == (False, None)


def test_budget(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Going over the budget fails even when every suppression has a reason."""
    monkeypatch.setattr(checker, "ROOT", tmp_path)
    monkeypatch.setattr(checker, "BUDGET", 1)
    line = "x = 1  # noqa: E501 - a long URL kept whole\n"
    (tmp_path / "a.py").write_text(line)
    assert checker.main(["a.py"]) == 0
    (tmp_path / "a.py").write_text(line * 2)
    assert checker.main(["a.py"]) == 1
