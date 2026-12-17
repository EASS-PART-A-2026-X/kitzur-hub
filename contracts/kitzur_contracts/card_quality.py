"""A cheap, deterministic quality gate for generated lecture flashcards.

Developer note: grounding proves that a card quotes the lecture, not that the quote is worth a
question. The lecturer's opening small talk quotes verbatim, and a template option set fits any
quote. These word checks catch both with no extra model call (decisions log, 2026-12-17).
"""

import re
from collections.abc import Sequence
from enum import StrEnum

# The keyless offline model's generic exam options, which fit any question.
OFFLINE_CHOICE_OPTIONS = (
    "האפשרות הנכונה לפי ההגדרה",
    "אפשרות שנכונה רק במקרה פרטי",
    "אפשרות שסותרת את ההגדרה",
    "אף אחת מהאפשרויות",
)
# Template options that say nothing about the lecture, so a card offering one is rejected.
PLACEHOLDER_OPTIONS = frozenset(
    {*OFFLINE_CHOICE_OPTIONS, "כל התשובות נכונות", "כל האפשרויות נכונות"}
)
# Greetings and small talk: a quote made mostly of these is not lecture content.
FILLER_WORDS = frozenset(
    {
        "יאללה", "טוב", "נעים", "מאוד", "בהצלחה", "אוקיי", "אוקי", "שלום", "תודה", "רבה",
        "בוקר", "ערב", "היי", "הי", "נו", "אממ", "אמ", "אה", "אהה", "יופי", "סבבה", "בסדר",
        "רגע", "שומעים", "רואים", "קדימה", "להתראות", "ביי", "חברים",
    }
)  # fmt: skip
# Function words that carry no topic, left out when counting and matching content words.
STOP_WORDS = frozenset(
    {
        "אני", "אתה", "את", "אתם", "אתן", "אנחנו", "הוא", "היא", "הם", "הן", "זה", "זאת",
        "זו", "אלה", "פה", "כאן", "שם", "משהו", "יש", "אין", "של", "על", "עם", "גם", "רק",
        "אז", "כי", "אם", "מה", "מי", "איך", "למה", "כל", "עוד", "עכשיו", "כן", "לא", "היה",
        "הייתה", "יהיה", "להיות", "אבל", "או", "כמו", "לי", "לך", "לכם", "לנו", "אותו",
        "אותה", "שלי", "שלנו", "ככה", "כזה", "סתם", "ממש", "בעצם", "פשוט", "ש", "ו", "ה",
        "ב", "ל", "מ", "כ",
    }
)  # fmt: skip
# Hebrew one-letter prefixes (and, the, in, to, from, that, as) glued to the next word.
PREFIX_LETTERS = "והבלמשכ"
# Only words longer than this lose a prefix letter, so short roots stay whole.
PREFIX_MIN_WORD = 3
# A cited segment with fewer distinct content words is small talk or logistics.
MIN_CONTENT_WORDS = 4
# A quote is small talk when filler words are more than this share of its words.
FILLER_SHARE_MAX = 0.5
WORD = re.compile(r"\w+")


class CardFlaw(StrEnum):
    """Why a generated flashcard is not worth showing."""

    FILLER_QUOTE = "filler_quote"
    PLACEHOLDER_OPTION = "placeholder_option"
    OFF_TOPIC = "off_topic"


def _words(text: str) -> list[str]:
    """Split text into case-folded words."""
    return WORD.findall(text.casefold())


def _content(words: list[str]) -> set[str]:
    """Keep the distinct words that are neither filler nor function words."""
    return {w for w in words if w not in FILLER_WORDS and w not in STOP_WORDS}


def _forms(text: str) -> set[str]:
    """Return each content word with and without one Hebrew prefix letter.

    Developer note: "במבחן" and "מבחן" name the same thing; keeping both forms of every word
    lets them match without a stemmer.
    """
    forms = set()
    for word in _content(_words(text)):
        forms.add(word)
        if len(word) > PREFIX_MIN_WORD and word[0] in PREFIX_LETTERS:
            forms.add(word[1:])
    return forms


def _filler_share(text: str) -> float:
    """Return the share of filler words in a text, 1 for a text without words."""
    words = _words(text)
    if not words:
        return 1.0
    return sum(w in FILLER_WORDS for w in words) / len(words)


def is_small_talk(text: str) -> bool:
    """Tell whether a transcript segment is too thin to ask a question about.

    Args:
        text: The segment text.

    Returns:
        True when it is mostly filler or has fewer than ``MIN_CONTENT_WORDS`` content words.
    """
    too_few = len(_content(_words(text))) < MIN_CONTENT_WORDS
    return too_few or _filler_share(text) > FILLER_SHARE_MAX


def _normalized(option: str) -> str:
    """Collapse an option's whitespace and drop its final punctuation for comparison."""
    return " ".join(option.split()).rstrip(".!?")


def card_flaws(prompt: str, options: Sequence[str], quote: str, excerpt: str) -> list[CardFlaw]:
    """List why a choice flashcard should be dropped.

    Args:
        prompt: The card's question.
        options: The card's answer options.
        quote: The grounded quote the card cites.
        excerpt: The full text of the cited segment.

    Returns:
        Every flaw found, empty when the card is acceptable.
    """
    flaws = []
    if is_small_talk(excerpt) or _filler_share(quote) > FILLER_SHARE_MAX:
        flaws.append(CardFlaw.FILLER_QUOTE)
    if any(_normalized(option) in PLACEHOLDER_OPTIONS for option in options):
        flaws.append(CardFlaw.PLACEHOLDER_OPTION)
    if not _forms(" ".join([prompt, *options])) & _forms(excerpt):
        flaws.append(CardFlaw.OFF_TOPIC)
    return flaws
