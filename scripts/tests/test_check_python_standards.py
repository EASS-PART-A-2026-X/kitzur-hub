"""Tests for the Python code-standards checker."""

import sys
import textwrap
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import check_python_standards as checker


def run_on(tmp_path: Path, source: str, name: str = "module.py") -> list[str]:
    """Write a module and return the checks it fails.

    Args:
        tmp_path: Pytest temporary folder.
        source: Module source (dedented).
        name: File name.

    Returns:
        The failed check names, in line order.
    """
    path = tmp_path / name
    path.write_text(textwrap.dedent(source))
    return [finding.check for finding in sorted(checker.check_file(path), key=lambda f: f.line)]


def test_literal_message_fails(tmp_path: Path) -> None:
    """A string literal at the raise site is an inline message."""
    assert run_on(tmp_path, 'def f():\n    raise ValueError("bad input")\n') == ["inline-message"]


def test_fstring_and_keyword_fail(tmp_path: Path) -> None:
    """f-strings and keyword arguments such as ``detail=`` are checked too."""
    source = """
    def f(x):
        raise ValueError(f"bad {x}")

    def g():
        raise HTTPException(404, detail="Course not found")
    """
    assert run_on(tmp_path, source) == ["inline-message", "inline-message"]


def test_assign_then_raise_loophole_fails(tmp_path: Path) -> None:
    """The ``msg = "..."; raise X(msg)`` form that Ruff EM101 suggests is still inline."""
    source = """
    def f():
        msg = "bad input"
        raise ValueError(msg)
    """
    assert run_on(tmp_path, source) == ["inline-message"]


def test_module_constant_outside_messages_fails(tmp_path: Path) -> None:
    """A text constant in an ordinary module is a second messages module."""
    source = """
    NO_RESULT = "Run ended without a result"

    def f():
        raise RuntimeError(NO_RESULT)
    """
    assert run_on(tmp_path, source) == ["inline-message"]


def test_messages_module_text_passes(tmp_path: Path) -> None:
    """Texts from the messages module, templates and passed-through errors are fine."""
    source = """
    from app import messages

    def f(exc, items):
        if items:
            raise ValueError(messages.UNKNOWN.format(items=", ".join(items)))
        raise ValueError(str(exc)) from exc
    """
    assert run_on(tmp_path, source) == []


def test_messages_module_itself_is_skipped(tmp_path: Path) -> None:
    """The messages module defines texts; it is not checked for inline messages."""
    source = 'X = "y"\n\ndef f():\n    raise ValueError(X)\n'
    assert run_on(tmp_path, source, name="messages.py") == []


def test_loose_dict_on_boundary_fails(tmp_path: Path) -> None:
    """``dict[str, object]`` in a public signature or a class field fails; private helpers pass."""
    source = """
    from typing import Any

    class Lease:
        input: dict[str, Any]

    def facts(data) -> dict[str, object]:
        return {}

    def _helper(data: dict[str, object]) -> None:
        return None
    """
    assert run_on(tmp_path, source) == ["untyped-dict", "untyped-dict"]


def test_opt_out_comment_silences_one_line(tmp_path: Path) -> None:
    """An explicit opt-out with a reason silences that line only."""
    source = (
        "def bind(value: dict[str, object]) -> None:"
        "  # standards: allow untyped-dict - SQLAlchemy API\n"
        "    return None\n"
    )
    assert run_on(tmp_path, source) == []


def test_opt_out_on_the_line_above(tmp_path: Path) -> None:
    """An opt-out too long for the line it covers may sit on the line above, and only there."""
    source = """
    TEXT = "Kept beside its validator"

    def f():
        # standards: allow inline-message - no messages module in this package
        raise ValueError(TEXT)

    def g():
        raise ValueError(TEXT)
    """
    assert run_on(tmp_path, source) == ["inline-message"]


def test_main_exit_code(tmp_path: Path) -> None:
    """``main`` returns 1 on a finding and 0 on clean code."""
    (tmp_path / "bad.py").write_text('def f():\n    raise ValueError("x y")\n')
    assert checker.main([str(tmp_path)]) == 1
    (tmp_path / "bad.py").write_text("def f():\n    return 1\n")
    assert checker.main([str(tmp_path)]) == 0


def test_unbounded_float_on_basemodel_fails(tmp_path: Path) -> None:
    """Bare float, Optional float, list[float], and unguarded Annotated aliases all fail."""
    source = """
    from typing import Annotated
    from pydantic import BaseModel, Field

    BadScore = Annotated[float, Field(ge=0.0, le=1.0)]

    class Reply(BaseModel):
        noul: float
        maybe: float | None = None
        vec: list[float]
        clamped_only: float = Field(ge=0.0, le=1.0)
        bad_list_field: list[float] = Field(allow_inf_nan=False)
    """
    assert run_on(tmp_path, source) == ["unbounded-float"] * 6


def test_bounded_float_forms_pass(tmp_path: Path) -> None:
    """Fields and aliases using allow_inf_nan=False or FiniteFloat pass; non-BaseModel skipped."""
    source = """
    from dataclasses import dataclass
    from typing import Annotated
    from pydantic import BaseModel, Field, FiniteFloat

    Score = Annotated[float, Field(ge=0.0, le=1.0, allow_inf_nan=False)]
    Vector = Annotated[list[Annotated[float, Field(allow_inf_nan=False)]], Field(min_length=1)]

    class Reply(BaseModel):
        noul: Annotated[float, Field(allow_inf_nan=False)]
        direct: float = Field(ge=0.0, allow_inf_nan=False)
        maybe: float | None = Field(default=None, allow_inf_nan=False)
        finite: FiniteFloat
        scores: list[Score]
        vec: list[Annotated[float, Field(allow_inf_nan=False)]]

    @dataclass
    class InternalMetric:
        value: float
    """
    assert run_on(tmp_path, source) == []


def test_unbounded_float_on_sqlmodel_and_subclasses_fails(tmp_path: Path) -> None:
    """SQLModel schemas and local subclasses of BaseModel/SQLModel are checked too."""
    source = """
    from pydantic import BaseModel, FiniteFloat
    from sqlmodel import SQLModel

    class BaseRow(SQLModel):
        good: FiniteFloat
        bad: float

    class ChildRow(BaseRow):
        more_bad: float | None = None

    class BaseDto(BaseModel):
        ok: FiniteFloat

    class ChildDto(BaseDto):
        leaky: list[float]
    """
    assert run_on(tmp_path, source) == ["unbounded-float"] * 3
