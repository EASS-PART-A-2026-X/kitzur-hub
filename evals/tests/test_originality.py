"""The independent copy check: runs of words shared with one past exam."""

from evals.originality import copied_share, is_original

EXAM = "רובוט מתחיל בפינה השמאלית העליונה של רשת ויכול לזוז רק ימינה או למטה בכל צעד"
FRESH = "סטודנטית אורזת תיק לטיול ארוך ורוצה לבחור ציוד מועיל בלי לעבור את המשקל המותר"


def test_a_copy_is_caught_despite_niqqud_and_punctuation() -> None:
    """Marks and punctuation do not hide a verbatim copy."""
    disguised = EXAM.replace("רובוט", "רוֹבּוֹט,").replace("רשת", "רֶשֶׁת.")
    assert copied_share(EXAM, EXAM) == 1.0
    assert copied_share(disguised, EXAM) == 1.0
    assert not is_original(disguised, [FRESH, EXAM])


def test_shared_words_in_another_order_are_original() -> None:
    """Only runs of words count, not course vocabulary."""
    assert copied_share(" ".join(reversed(EXAM.split())), EXAM) == 0.0
    assert is_original(FRESH, [EXAM])


def test_the_limit_is_half_of_the_words_from_one_exam() -> None:
    """A copied half passes, a copied majority does not, and two exams are not added up."""
    copied, fresh = EXAM.split(), FRESH.split()
    assert is_original(" ".join(copied[:6] + fresh[:6]), [EXAM])
    assert not is_original(" ".join(copied[:7] + fresh[:6]), [EXAM])
    assert is_original(" ".join(copied[:6] + fresh[:6]), [EXAM, FRESH])


def test_a_short_instruction_is_never_a_copy() -> None:
    """Standard instructions of a few words repeat across every exam."""
    assert is_original(" ".join(EXAM.split()[:7]), [EXAM])
