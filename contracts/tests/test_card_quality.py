"""The flashcard quality gate shared by the AI service validator and the backend save path."""

from kitzur_contracts.card_quality import (
    OFFLINE_CHOICE_OPTIONS,
    CardFlaw,
    card_flaws,
    is_small_talk,
)

# The card the owner found on "EASS שיעור 1": opening small talk with template options.
SMALL_TALK = "יאללה, אנחנו רקורד. טוב. נעים מאוד. משהו סודי פה? טוב, בהצלחה."
SMALL_TALK_PROMPT = f'לפי ההרצאה, איזו טענה מתארת נכון את הנאמר: "{SMALL_TALK}"?'
CONTENT = "כן, נוסחת הנסיגה היא שאלה קלאסית במבחן על תכנות דינמי"
CONTENT_PROMPT = "איזו שאלה קלאסית מופיעה במבחן?"
CONTENT_OPTIONS = ["נוסחת הנסיגה", "מיון מהיר"]


def test_the_owners_small_talk_card_is_rejected() -> None:
    """Filler quote and placeholder options are both reported."""
    flaws = card_flaws(SMALL_TALK_PROMPT, OFFLINE_CHOICE_OPTIONS, SMALL_TALK, SMALL_TALK)

    assert CardFlaw.FILLER_QUOTE in flaws
    assert CardFlaw.PLACEHOLDER_OPTION in flaws


def test_a_content_card_passes() -> None:
    """A question on the segment's subject with specific options has no flaw."""
    assert card_flaws(CONTENT_PROMPT, CONTENT_OPTIONS, "נוסחת הנסיגה", CONTENT) == []


def test_a_filler_quote_of_a_content_segment_is_rejected() -> None:
    """Quoting only the greeting of a longer segment is still small talk."""
    excerpt = f"טוב, יאללה, בהצלחה. {CONTENT}"

    flaws = card_flaws(CONTENT_PROMPT, CONTENT_OPTIONS, "טוב, יאללה, בהצלחה", excerpt)

    assert flaws == [CardFlaw.FILLER_QUOTE]


def test_a_card_sharing_no_word_with_its_segment_is_off_topic() -> None:
    """A question and options about another subject miss the cited segment."""
    flaws = card_flaws("מהי סיבוכיות של מיון?", ["O(n log n)", "O(n)"], "נוסחת הנסיגה", CONTENT)

    assert flaws == [CardFlaw.OFF_TOPIC]


def test_a_prefixed_word_matches_its_bare_form() -> None:
    """The bare word מבחן in the question matches במבחן in the segment."""
    assert card_flaws("מה יופיע מבחן?", ["רקורסיה", "גרפים"], "נוסחת הנסיגה", CONTENT) == []


def test_a_placeholder_option_matches_despite_spacing_and_period() -> None:
    """Whitespace and a final period do not hide a template option."""
    options = [*CONTENT_OPTIONS, "אף  אחת מהאפשרויות."]

    assert card_flaws(CONTENT_PROMPT, options, "נוסחת הנסיגה", CONTENT) == [
        CardFlaw.PLACEHOLDER_OPTION
    ]


def test_small_talk_and_logistics_segments_are_thin() -> None:
    """Greetings and a goodbye are thin; a sentence of lecture content is not."""
    assert is_small_talk(SMALL_TALK)
    assert is_small_talk("להתראות בשבוע הבא")
    assert is_small_talk("")
    assert not is_small_talk(CONTENT)
