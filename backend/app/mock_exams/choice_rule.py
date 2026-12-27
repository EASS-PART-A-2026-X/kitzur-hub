"""Take the "answer two of the three parts" rule out of a question's text.

Developer note: ``choose_k`` says that a rule exists, but its wording lives only in the free text
of the prompt. The clause is therefore found by its shape (a verb of choosing or answering, a
count, and the parts), in Hebrew and English, and only in a question that has ``choose_k``. Text
that does not match is left alone: a leftover rule is better than a lost instruction.
"""

import re

_HEBREW_VERB = (
    r"(?:(?:יש|עליכם|עליך|נא)\s+ל(?:בחור|ענות|פתור|השיב)|"
    r"בחר(?:ו|י)?|ענ(?:ו|ה|י)|פתר(?:ו|י)?|פתור|השיב(?:ו|י)?|השב)"
)
_ENGLISH_VERB = r"(?:choose|answer|pick|select|solve|complete)"
_HEBREW_COUNT = (
    r"(?:אחד|אחת|שני|שתי|שניים|שתיים|שלוש(?:ה|ת)?|ארבע(?:ה|ת)?|חמ(?:ש|ישה|ישת)|שש(?:ה|ת)?|\d+)"
)
_ENGLISH_COUNT = r"(?:one|two|three|four|five|six|\d+)"
# A few words may stand between the count and the noun: "two of the three following parts".
_FILLER = r"(?:[^\s.,;:!?()]+\s+){0,5}?"
_HEBREW_NOUN = r"(?:תתי[\s-]*)?ה?סעיפים(?:\s+(?:הבאים|שלהלן|בלבד))*"
_ENGLISH_NOUN = r"(?:sub-?)?parts(?:\s+(?:below|only))*"
_CLAUSE = (
    rf"(?:בשאלה\s+זו\s*,?\s*)?{_HEBREW_VERB}\s+(?:על\s+|את\s+)?(?:רק\s+)?{_HEBREW_COUNT}\s+"
    rf"{_FILLER}{_HEBREW_NOUN}"
    rf"|(?:in\s+this\s+question\s*,?\s*)?{_ENGLISH_VERB}\s+(?:any\s+|only\s+)?{_ENGLISH_COUNT}\s+"
    rf"{_FILLER}{_ENGLISH_NOUN}"
)
# The clause opens a sentence, and is either all of it or joined to what follows.
_CHOICE_RULE = re.compile(
    rf"(?:(?<=^)|(?<=[.!?:;\n])|(?<=[.!?:;\n]\s))\s*(?:{_CLAUSE})(?:\s*\([^)]*\))?"
    r"\s*(?:[.!:;]+|,\s*(?:and\s+|ו(?=[א-ת]))?|\s+and\s+|\s+ו(?=[א-ת])|$)\s*",
    re.IGNORECASE,
)


def without_choice_rule(prompt: str) -> str:
    """Remove the sentence or clause that tells the student how many parts to answer.

    Args:
        prompt: The text of a question with ``choose_k``.

    Returns:
        The text without the rule, empty when it held nothing else.
    """
    return _CHOICE_RULE.sub(" ", prompt, count=1).strip()
