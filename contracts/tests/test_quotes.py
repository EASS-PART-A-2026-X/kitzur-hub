"""Quote normalization shared by the AI service validator and the backend guard."""

from kitzur_contracts.enums import SpeakerRole
from kitzur_contracts.limits import QUOTE_MAX
from kitzur_contracts.quotes import clip_quote, grounded_quote, normalize_quote
from kitzur_contracts.speakers import SPEAKER_LABELS

EXCERPT = "המרצה אמר שהמבחן יכלול שאלה על תכנון דינמי ועל אלגוריתם קנפסק"


def test_normalize_collapses_whitespace_and_trims_marks() -> None:
    """Spacing, quote marks and a trailing ellipsis do not count as differences."""
    assert normalize_quote('  "שלום   עולם..." ') == "שלום עולם"


def test_clip_keeps_word_boundary() -> None:
    """A long quote is cut to the limit at a whole word."""
    words = ["abcdefghi"] * 13
    clipped = clip_quote(" ".join(words))
    assert len(clipped) <= QUOTE_MAX
    assert clipped.split(" ")[-1] == "abcdefghi"


def test_grounded_quote_accepts_respaced_quote() -> None:
    """A faithful quote with different spacing and quote marks is grounded."""
    assert grounded_quote('"שאלה  על תכנון דינמי"', EXCERPT) == "שאלה על תכנון דינמי"


def test_grounded_quote_rejects_paraphrase() -> None:
    """Words the lecturer did not say are not a quote."""
    assert grounded_quote("המבחן יהיה קל מאוד", EXCERPT) is None


def test_every_role_has_a_speaker_label() -> None:
    """Each speaker role has exactly one Hebrew label, and labels are distinct."""
    assert set(SPEAKER_LABELS) == set(SpeakerRole)
    assert len(set(SPEAKER_LABELS.values())) == len(SpeakerRole)
