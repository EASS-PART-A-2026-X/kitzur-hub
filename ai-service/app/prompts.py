"""Every model-facing text: agent instructions, the user prompt, retry reasons, canned answers.

Developer note: the excerpt line format is built from the same pieces for the prompt the model
reads, the example in the instructions and the offline model's parser, so the three cannot drift.
"""

import re

from kitzur_contracts.ai_stream import LectureAnswerRequest
from kitzur_contracts.enums import SpeakerRole
from kitzur_contracts.limits import MAX_CITATIONS, QUOTE_MAX
from kitzur_contracts.speakers import SPEAKER_LABELS

EXCERPT_OPEN = "["
EXCERPT_SEPARATOR = " | "
EXCERPT_CLOSE = "] "
EXCERPT_LINE_FORMAT = (
    f"{EXCERPT_OPEN}{{ref}}{EXCERPT_SEPARATOR}{{time}}{EXCERPT_SEPARATOR}{{speaker}}"
    f"{EXCERPT_CLOSE}{{text}}"
)
# Captures the ref and the text of each excerpt line in a prompt.
EXCERPT_LINE_PATTERN = re.compile(
    rf"^{re.escape(EXCERPT_OPEN)}([^\s|\]]+){re.escape(EXCERPT_SEPARATOR)}[^\]]*"
    rf"{re.escape(EXCERPT_CLOSE)}(.+)$",
    re.MULTILINE,
)
EXAMPLE_EXCERPT_LINE = EXCERPT_LINE_FORMAT.format(
    ref="S1", time="12:30", speaker=SPEAKER_LABELS[SpeakerRole.LECTURER], text="טקסט"
)

QUESTION_HEADER = "שאלה: "
EXCERPTS_HEADER = "קטעי הרצאה:"

GENERAL_INSTRUCTIONS = (
    "ענה בעברית, בקצרה (עד ארבעה משפטים), על שאלה של סטודנט. "
    "התשובה היא ידע כללי ולא ציטוט של המרצה, לכן אל תייחס אותה להרצאות."
)

LECTURE_INSTRUCTIONS = (
    f"ענה על שאלת הסטודנט רק מתוך קטעי ההרצאה שסופקו, בפורמט {EXAMPLE_EXCERPT_LINE}. "
    "אם התשובה נמצאת בקטעים: supported=true, answer בעברית בשלושה עד חמישה משפטים, "
    f"citations עם 1 עד {MAX_CITATIONS} פריטים שמשתמשים רק במזהי segment_ref שסופקו "
    f"וציטוט מילולי קצר מהקטע (עד {QUOTE_MAX} תווים), general_answer=null. "
    "אם התשובה לא נמצאת בקטעים: supported=false, answer=null, citations=[], "
    "ו-general_answer תשובת ידע כללי קצרה בעברית (שניים עד שלושה משפטים) שלא מזכירה את ההרצאות."
)

RETRY_NO_GENERAL_ANSWER = "supported=false requires a non-empty general_answer"
RETRY_NO_ANSWER = "supported=true requires a non-empty answer"
RETRY_NO_CITATIONS = "supported=true requires at least one citation"
RETRY_UNKNOWN_REF = "unknown segment_ref {unknown}; use only: {allowed}"
RETRY_NOT_VERBATIM = "quote for {refs} is not verbatim from that excerpt; copy its words"

# A question containing this marker makes the offline demo model answer "not in the lectures".
OFFLINE_UNSUPPORTED_MARKER = "[offline-unsupported]"
OFFLINE_GENERAL_ANSWER = "זו תשובת הדגמה כללית ממצב לא מקוון, ללא מודל שפה אמיתי."
OFFLINE_LECTURE_ANSWER = "תשובת הדגמה ממצב לא מקוון, על בסיס הקטע {ref} מההרצאה."


def lecture_prompt(body: LectureAnswerRequest) -> str:
    """Format the question and excerpts as compact prompt lines.

    Args:
        body: The validated question and lecture excerpts.

    Returns:
        The user prompt, one excerpt line per segment.
    """
    lines = [
        EXCERPT_LINE_FORMAT.format(
            ref=s.ref, time=s.time, speaker=SPEAKER_LABELS[s.speaker], text=s.text
        )
        for s in body.segments
    ]
    return f"{QUESTION_HEADER}{body.question}\n\n{EXCERPTS_HEADER}\n" + "\n".join(lines)
