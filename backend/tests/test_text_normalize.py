"""The one spelling of Hebrew marks and quotes shared by grading and search."""

import pytest

from app.text_normalize import normalize_marks


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("שָׁלוֹם", "שלום"),
        ("תֵּל\u05beאָבִיב", "תל\u05beאביב"),
        ("עפ״מ “x” „y‟", 'עפ"מ "x" "y"'),
        ("ג׳ ‘x’ ‚y‛", "ג' 'x' 'y'"),
        ("plain 'text' \"here\"", "plain 'text' \"here\""),
    ],
)
def test_marks_and_quotes_have_one_spelling(text: str, expected: str) -> None:
    """Niqqud goes, quotes are straight, and the maqaf stays."""
    assert normalize_marks(text) == expected
