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
from pydantic import ValidationError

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
        ("[A, B, C, D.]", LETTERS),
        ("[A-B, B-C.]", PATH),
        ("1.0, 0.50", sequence("1", "0.5")),
        (".5 1", sequence("0.5", "1")),
        ("+1, 0, -1.0", sequence("1", "0", "-1")),
        ("1, 0", sequence("+1", "0.0")),
        ("עפ״מ", exact('עפ"מ')),
        ("עפ”מ, ג׳", sequence('עפ"מ', "ג'")),
        ("שָׁלוֹם", exact("שלום")),
        ("O(n²)", exact("O(n^2)")),
        ("O(n^10)", exact("O(n¹⁰)")),
        ("n², n", sequence("n^2", "n")),
        ("X ≤ 5", exact("X <= 5")),
        ("X >= 5", exact("X ≥ 5")),
        ("O(n log n).", exact("O(n log n)")),
        ("a.", exact("a.")),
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
        ("A. B. C. D.", LETTERS),
        ("A.B, C, D", LETTERS),
        ("AB, C, D", LETTERS),
        ("ab, cd", LETTERS),
        ("סדר: A, B, C, D", LETTERS),
        ("0, 01, 2", sequence("0", "0", "1", "2")),
        ("A≥B≥C≥D", LETTERS),
        ("a:b - c", sequence("a:b", "c")),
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
        ("A-B, B-D", PATH),
        ("10, 2", sequence("1", "2", "3")),
        ("0.3, 1", sequence("0", "1")),
        ("01, 1", sequence("1", "01")),
        ("1, 00", sequence("1", "0")),
        ("O(n^3)", exact("O(n²)")),
        ("X < 5", exact("X <= 5")),
        ("a", exact("a.")),
    ],
)
def test_clear_wrong_answers_stay_wrong(text: str, key: FinalKey) -> None:
    """A readable answer that differs from the key is graded wrong, not refused."""
    assert not match_final("p", text, key)


@pytest.mark.parametrize(
    "text",
    [
        "[A-B], [B-C]",
        "{A-B}, {B-C}",
        "A<->B, B<->C",
        "B<-A, C<-B",
        "A-B, B-C)",
        "A-B:5, B-C:3",
        "A-B=5, B-C=3",
        "1.A-B, 2.B-C",
    ],
)
def test_signs_stuck_to_an_edge_are_an_error_to_fix(text: str) -> None:
    """A bracket, arrow head, weight or number on an edge's end is a 422, not a wrong grade."""
    with pytest.raises(GradingError) as raised:
        match_final("p", text, PATH)
    assert raised.value.problem.code == GradingErrorCode.EDGE_INVALID


def test_a_sign_in_a_node_name_is_part_of_the_name() -> None:
    """A key whose nodes hold a sign accepts that sign."""
    key = edges(("v_1", "a:b"), ("a:b", "x²"))
    assert match_final("p", "v_1-a:b, a:b-x²", key)
    assert not match_final("p", "v_1-a:b, a:b-v_1", key)


@pytest.mark.parametrize("dash", ["-", "\u2010", "\u2013", "\u2212", "\u05be"])
def test_a_node_name_cannot_hold_a_dash_of_any_kind(dash: str) -> None:
    """Every such sign is read as the dash between two ends, so the edge could not be typed."""
    with pytest.raises(ValidationError, match="should match pattern"):
        edges((f"תל{dash}אביב", "חיפה"))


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
