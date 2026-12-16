"""Shared lecture analysis request data: a short Hebrew Algorithms lecture with exam hints."""

COURSE = "אלגוריתמים 1"
TITLE = "הרצאה 1: סריקות גרפים"


def segment(index: int, text: str, speaker: str = "lecturer") -> dict:
    """Build one transcript segment.

    Args:
        index: The real segment index.
        text: The segment text.
        speaker: The speaker role.

    Returns:
        The segment as a request dict.
    """
    return {
        "segment_index": index,
        "timestamp": f"00:{index:02d}:10",
        "speaker": speaker,
        "text": text,
    }


SEGMENTS = [
    segment(10, "היום נלמד סריקה לרוחב, BFS, שמבקרת בגרף לפי שכבות."),
    segment(11, "שימו לב, זה יופיע במבחן: BFS מוצא מסלול קצר ביותר רק בגרף לא ממושקל."),
    segment(12, "טעות נפוצה היא להפעיל BFS על גרף עם משקלים שונים."),
    segment(13, "האם צריך לדעת את ההוכחה במבחן?", speaker="student"),
    segment(14, "כן, את ההוכחה של נכונות BFS צריך לדעת."),
    segment(15, "זה מבחן טוב לאינטואיציה, אבל נמשיך ל-DFS."),
    segment(16, "ב-DFS הולכים לעומק לפני שחוזרים אחורה."),
]
TEXTS = {s["segment_index"]: s["text"] for s in SEGMENTS}


def by_index(*indices: int) -> list[dict]:
    """Return the sample segments with the given indices, in order."""
    return [s for s in SEGMENTS if s["segment_index"] in indices]
