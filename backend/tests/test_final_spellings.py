"""Student spellings of a final answer: each is graded right or is a 422, never silently wrong."""

import pytest
from kitzur_contracts.final_keys import (
    EdgeListFinalKey,
    ExactStringFinalKey,
    FinalFormat,
    FinalKey,
    NumberFinalKey,
    SequenceFinalKey,
)

from app.final_answers import match_final
from app.grading_errors import GradingError, GradingErrorCode


def sequence(*items: str, ordered: bool = True) -> SequenceFinalKey:
    """A sequence key."""
    return SequenceFinalKey(format=FinalFormat.SEQUENCE, items=list(items), ordered=ordered)


def number(value: float, tolerance: float = 0.0) -> NumberFinalKey:
    """A number key."""
    return NumberFinalKey(format=FinalFormat.NUMBER, value=value, tolerance=tolerance)


def edges(*pairs: tuple[str, str]) -> EdgeListFinalKey:
    """An edge list key."""
    return EdgeListFinalKey(format=FinalFormat.EDGE_LIST, edges=list(pairs))


def exact(value: str) -> ExactStringFinalKey:
    """An exact string key."""
    return ExactStringFinalKey(format=FinalFormat.EXACT_STRING, value=value)


LETTERS = sequence("A", "B", "C", "D")
SIGNED = sequence("3", "-1", "0")
EDGE_ITEMS = sequence("A-B", "B-C")
ARROW_ITEMS = sequence("A->B", "B->C")
PATH = edges(("A", "B"), ("B", "C"))


@pytest.mark.parametrize(
    ("text", "key"),
    [
        ("A B C D", LETTERS),
        ("A; B; C; D", LETTERS),
        ("A->B->C->D", LETTERS),
        ("A -> B -> C -> D", LETTERS),
        ("A --> B => C > D", LETTERS),
        ("A→B→C→D", LETTERS),
        ("A ⇒ B ⇒ C ⇒ D", LETTERS),
        ("A, B, C, D.", LETTERS),
        ("[A, B, C, D].", LETTERS),
        ("A,\u200b B,\u061c C, D\ufeff", LETTERS),
        ("3, -1, 0", SIGNED),
        ("3 -1 0", SIGNED),
        ("3 -> -1 -> 0", SIGNED),
        ("3→-1→0", SIGNED),
        ("3, \u22121, 0", SIGNED),
        ("0, -∞", sequence("0", "-∞")),
        ("A-B, B-C", EDGE_ITEMS),
        ("A - B, B - C", EDGE_ITEMS),
        ("A->B, B->C", EDGE_ITEMS),
        ("A→B, B→C", ARROW_ITEMS),
        ("A–B B–C", ARROW_ITEMS),
        ("<, >, <", sequence("<", ">", "<")),
        ("merge-sort, heap", sequence("merge-sort", "heap")),
        ("A→B, B→C", PATH),
        ("A–B, B \u2014 C", PATH),
        ("(A→B), (B→C)", PATH),
        ("A-B, B-C.", PATH),
        ("\u22122", number(-2)),
        ("n\u22121", exact("n-1")),
        ("n-1", exact("n\u22121")),
    ],
)
def test_right_answers_in_any_spelling(text: str, key: FinalKey) -> None:
    """Arrows, unusual dashes, a closing full stop and invisible marks do not cost the points."""
    assert match_final("p", text, key)


@pytest.mark.parametrize(
    ("text", "key"),
    [
        ("A-B-C-D", LETTERS),
        ("A - B - C - D", LETTERS),
        ("A- B- C- D", LETTERS),
        ("A -B -C -D", LETTERS),
        ("A–B–C–D", LETTERS),
        ("A, B-C, D", LETTERS),
        ("A | B | C | D", LETTERS),
        ("A / B / C / D", LETTERS),
        ("A ← B ← C ← D", LETTERS),
        ("A < B < C < D", LETTERS),
        ("(A), (B), (C), (D)", LETTERS),
        ("ABCD", LETTERS),
        ("0012", sequence("0", "0", "1", "2")),
        ("3 - 1 0", SIGNED),
        ("3-1-0", SIGNED),
        ("A -B, B -C", EDGE_ITEMS),
    ],
)
def test_unclear_sequences_are_an_error_to_fix(text: str, key: SequenceFinalKey) -> None:
    """Text whose items cannot be told apart is a 422, not a wrong grade."""
    with pytest.raises(GradingError, match="separated by commas") as raised:
        match_final("p", text, key)
    assert raised.value.problem.code == GradingErrorCode.SEQUENCE_UNCLEAR


@pytest.mark.parametrize(
    ("text", "key"),
    [
        ("A, C, B, D", LETTERS),
        ("A→C→B→D", LETTERS),
        ("A, B, C", LETTERS),
        ("A", LETTERS),
        ("10", sequence("10", "3", "7")),
        ("3, 1, 0", SIGNED),
        ("A-C, B-C", EDGE_ITEMS),
        ("3", sequence("2")),
        ("A→C, B→C", PATH),
    ],
)
def test_clear_wrong_answers_stay_wrong(text: str, key: FinalKey) -> None:
    """A readable answer that differs from the key is graded wrong, not refused."""
    assert not match_final("p", text, key)


@pytest.mark.parametrize(
    ("typed", "key"),
    [
        ("כן", exact("כן\u200f")),
        ("0, 1", sequence("\u200e0", "1\u061c")),
        ("A-B", edges(("A\u200f", "\u200bB"))),
    ],
)
def test_invisible_marks_in_a_key_are_ignored(typed: str, key: FinalKey) -> None:
    """A mark the student cannot see in the key never makes the answer wrong."""
    assert match_final("p", typed, key)


@pytest.mark.parametrize(
    ("text", "key", "right"),
    [
        ("0.4", number(0.3, 0.1), True),
        ("0.2", number(0.3, 0.1), True),
        ("0.41", number(0.3, 0.1), False),
        ("1.1", number(1, 0.1), True),
        ("1e-999999999", number(0), True),
        ("2.33", number(7 / 3), True),
        ("2.3333", number(7 / 3), True),
        ("2.3333333333333333333", number(7 / 3), True),
        ("2.33", number(2.3333), True),
        ("0.3", number(0.1 + 0.2), True),
        ("0.67", number(2 / 3), True),
        ("2.3", number(7 / 3), False),
        ("2.34", number(7 / 3), False),
        ("-2.33", number(7 / 3), False),
        ("0.028", number(1 / 36), True),
        ("0.03", number(1 / 36), False),
        ("0", number(0.00123), False),
        ("0.13", number(0.125), False),
        ("2.34", number(2.35), False),
        ("2.33", number(2.3333, 0.001), False),
    ],
)
def test_number_edges_and_long_decimals(text: str, key: NumberFinalKey, right: bool) -> None:
    """The tolerance edge is exact; a long decimal key accepts an answer rounded to hundredths."""
    assert match_final("p", text, key) is right


def test_every_answer_on_the_tolerance_edge_is_right() -> None:
    """Float subtraction never pushes an answer exactly on the edge outside it."""
    for cents in range(1000):
        key = number(cents / 100, 0.1)
        assert match_final("p", f"{(cents + 10) / 100}", key), key
        assert match_final("p", f"{(cents - 10) / 100}", key), key
