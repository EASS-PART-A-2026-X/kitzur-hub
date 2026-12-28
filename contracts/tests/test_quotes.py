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


def test_grounded_quote_rejects_single_letter_and_partial_word() -> None:
    """A single letter or partial-word substring cannot pass as a grounded citation."""
    assert grounded_quote("א", EXCERPT) is None
    assert grounded_quote("תכנ", EXCERPT) is None
    assert grounded_quote("המרצה", EXCERPT) is None
    assert grounded_quote("שלום", "שלום") == "שלום"
    assert (
        grounded_quote(
            "שימו לב שזה פסאודו פולינומי", "זמן הריצה הוא O(nW) ושימו לב שזה פסאודו פולינומי"
        )
        == "שימו לב שזה פסאודו פולינומי"
    )


def test_has_foreign_script_detects_arabic_cjk_and_cyrillic_only() -> None:
    """Foreign-script leaks are caught while Hebrew, English and math stay valid."""
    from kitzur_contracts.quotes import has_foreign_script

    assert has_foreign_script("תשובה בעברית עם BFS ו-O(n log n)") is False
    assert has_foreign_script("תשובה لا") is True
    assert has_foreign_script("תשובה 是") is True
    assert has_foreign_script("תשובה лож") is True


def test_every_role_has_a_speaker_label() -> None:
    """Each speaker role has exactly one Hebrew label, and labels are distinct."""
    assert set(SPEAKER_LABELS) == set(SpeakerRole)
    assert len(set(SPEAKER_LABELS.values())) == len(SpeakerRole)
