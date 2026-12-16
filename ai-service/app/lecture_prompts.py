"""Model-facing texts of the lecture analysis agents: instructions, user prompts, retry reasons.

Developer note: every segment is shown with its real ``segment_index`` in one line format, so the
instructions, the prompt and the grounding validator all speak about the same numbers.
"""

from kitzur_contracts.enums import RadarSignalKind
from kitzur_contracts.lecture_analysis import LectureSummaryDraft, RadarHitDraft
from kitzur_contracts.lecture_stream import (
    LectureSummaryRequest,
    PracticeCardsRequest,
    RadarClassifyRequest,
    TranscriptSegmentInput,
)
from kitzur_contracts.limits import (
    CHOICE_OPTIONS_MAX,
    CHOICE_OPTIONS_MIN,
    EXAM_RUBRIC_ITEMS_MAX,
    EXAM_RUBRIC_ITEMS_MIN,
    LECTURE_CARDS_MAX,
    LECTURE_CARDS_MIN,
    QUOTE_MAX,
    SUMMARY_BULLETS_MAX,
    SUMMARY_SECTIONS_MAX,
)
from kitzur_contracts.messages import LIST_SEPARATOR
from kitzur_contracts.questions import AnswerType
from kitzur_contracts.speakers import SPEAKER_LABELS
from pydantic import TypeAdapter

from app.exam_prompts import RADAR_SECTION, SECTION_SEPARATOR, section
from app.prompts import COURSE_HEADER

# A card is worth one exam part's typical points, so its rubric reads like an exam rubric.
CARD_POINTS = 10.0
CARD_PART_ID = "p1"
CARD_PART_LABEL = "א"

LECTURE_HEADER = "הרצאה: "
SEGMENTS_SECTION = "מקטעי התמליל"
WINDOWS_SECTION = "חלונות מועמדים"
CHUNKS_SECTION = "סיכומי חלקי ההרצאה (JSON)"
SUMMARY_SECTION = "סיכום ההרצאה (JSON)"
RADAR_HITS_SECTION = RADAR_SECTION

SEGMENT_LINE = "[segment_index={index} | {timestamp} | {speaker}] {text}"
WINDOW_HEADER = "=== חלון {number} | מקטעים שנמצאו: {matched} ==="
RADAR_HIT_LINE = '- segment_index={index} | {topic} | {kind} | "{quote}"'
SUMMARIES = TypeAdapter(list[LectureSummaryDraft])

RADAR_KINDS = LIST_SEPARATOR.join(kind.value for kind in RadarSignalKind)

RADAR_INSTRUCTIONS = (
    "אתם מסווגים רגעים בהרצאה אוניברסיטאית שבהם המרצה רומז מה יופיע במבחן או איך לענות "
    f"על שאלות בחינה. כל חלון ב'{WINDOWS_SECTION}' נמצא בחיפוש מילות מפתח, וחלק מהחלונות "
    "הם התרעות שווא. החזירו hit כשהמרצה, או תשובה שלו לשאלת סטודנט, מסמנים נושא, סוג "
    "שאלה, מלכודת או אופן ניסוח תשובה שמצופה בבחינה (כולל הוראות כמו 'כשנשאלים', "
    "'כשמבקשים', 'סוג שאלה נוסף', 'בשאלות הוכח או הפרך'). signal_kind הוא אחד מ: "
    f"{RADAR_KINDS}. {RadarSignalKind.EXPLICIT_EXAM.value}: אמירה מפורשת שזה יופיע או "
    f"סוג שאלה שמופיע בבחינה. {RadarSignalKind.EMPHASIS.value}: הדגשה מה בודקים או איך "
    f"צריך לכתוב תשובה כדי לקבל נקודות. {RadarSignalKind.COMMON_TRAP.value}: טעות נפוצה "
    f"או מלכודת שסטודנטים נופלים בה בשאלות. {RadarSignalKind.STUDENT_QA.value}: סטודנט "
    "שואל על הבחינה והמרצה עונה בתוכן. התעלמו מביטויים אגביים (למשל 'במבחן התוצאה', "
    "'המבחן האמיתי של אלגוריתם', 'חשוב שתבינו' בלי קשר לשאלות), מלוגיסטיקה (חדר, תאריך, "
    "הגשת תרגיל בית), מנושאים שהמרצה אומר במפורש שלא יופיעו במבחן ומבדיחות. לכל hit: "
    "segment_index של המקטע שבו נאמר הרמז, מתוך החלון; topic בעברית שמתאר את החומר עצמו "
    "ולא את הרמז; reason משפט עברי קצר; quote ציטוט מילולי מדויק מטקסט אותו מקטע (עד "
    f"{QUOTE_MAX} תווים), בלי ניסוח מחדש ובלי המצאה. hit אחד לכל רגע. אם אין רמזים "
    'אמיתיים החזירו {"hits": []}. החזירו JSON בלבד: {"hits": [...]}.'
)

SUMMARY_INSTRUCTIONS = (
    "אתם כותבים סיכום עברי של הרצאה אוניברסיטאית: overview, פסקה קצרה על הרעיונות "
    f"המרכזיים, ו-sections, ציר זמן של עד {SUMMARY_SECTIONS_MAX} נושאים לפי סדר ההרצאה. לכל "
    f"section: title קצר, 1 עד {SUMMARY_BULLETS_MAX} bullets עם הנקודות החשובות (הגדרות, "
    "משפטים, דוגמאות, אזהרות), segment_index של המקטע שבו הנושא מתחיל, ו-quote ציטוט "
    f"מילולי מדויק מאותו מקטע (עד {QUOTE_MAX} תווים). כשיש '{SEGMENTS_SECTION}', השתמשו רק "
    f"ב-segment_index שמופיעים שם. כשיש '{CHUNKS_SECTION}', אחדו את הסיכומים לסיכום אחד "
    "רציף: מזגו נושאים שחוזרים, שמרו על סדר הזמנים, והעתיקו לכל section את ה-segment_index "
    "ואת ה-quote של אחד מה-sections שמוזגו לתוכו, בדיוק כפי שהם. אל תמציאו מספרים "
    'וציטוטים. החזירו JSON בלבד: {"overview": ..., "sections": [...]}.'
)

CARDS_INSTRUCTIONS = (
    f"אתם כותבים {LECTURE_CARDS_MIN} עד {LECTURE_CARDS_MAX} כרטיסי תרגול בעברית מתוך הרצאה "
    "אוניברסיטאית, כדי לבדוק הבנה של החומר החשוב ביותר. העדיפו את הנושאים שב"
    f"'{RADAR_HITS_SECTION}' ואחריהם את הנושאים המרכזיים שב'{SUMMARY_SECTION}'. לכל כרטיס: "
    "prompt (השאלה), topic, segment_index של המקטע שעליו הכרטיס מבוסס, מתוך "
    f"'{SEGMENTS_SECTION}' בלבד, quote ציטוט מילולי מדויק מאותו מקטע (עד {QUOTE_MAX} "
    f"תווים), ו-part אחד בלי sub_parts: id={CARD_PART_ID}, label={CARD_PART_LABEL}, "
    f"points={CARD_POINTS:g}, grounding=null. שלבו את שני הסוגים, לפחות כרטיס אחד מכל סוג. "
    f"{AnswerType.CHOICE.value}: {CHOICE_OPTIONS_MIN} עד {CHOICE_OPTIONS_MAX} options שונות, "
    f"correct_index נכון ו-explanation קצר. {AnswerType.RUBRIC.value}: model_solution מלא "
    f"ו-{EXAM_RUBRIC_ITEMS_MIN} עד {EXAM_RUBRIC_ITEMS_MAX} פריטי rubric עם מזהים ייחודיים "
    f"(r1, r2, ...) שסכום הניקוד שלהם {CARD_POINTS:g}. אל תשתמשו ב-"
    f'{AnswerType.FINAL.value}. החזירו JSON בלבד: {{"cards": [...]}}.'
)

RETRY_REASON_SEPARATOR = "; "
RETRY_UNKNOWN_SEGMENT = (
    "unknown segment_index {unknown}; use only segment_index values shown in the prompt"
)
RETRY_NOT_VERBATIM = (
    "quote for segment_index {indices} is not verbatim from that segment; copy its exact words"
)
RETRY_CARDS_COUNT = "write {low} to {high} cards, not {count}"
RETRY_CARDS_MIX = "mix answer types: at least one choice card and one rubric card"


def segment_line(segment: TranscriptSegmentInput) -> str:
    """Format one transcript segment with its real index, time and speaker.

    Args:
        segment: The segment.

    Returns:
        The segment as one prompt line.
    """
    return SEGMENT_LINE.format(
        index=segment.segment_index,
        timestamp=segment.timestamp,
        speaker=SPEAKER_LABELS[segment.speaker],
        text=segment.text,
    )


def _header(course_name: str, lecture_title: str) -> str:
    """Format the course and lecture lines that open every lecture prompt."""
    return f"{COURSE_HEADER}{course_name}\n{LECTURE_HEADER}{lecture_title}"


def _segments_section(segments: list[TranscriptSegmentInput]) -> str:
    """Format the transcript segments as one titled section."""
    return section(SEGMENTS_SECTION, "\n".join(segment_line(s) for s in segments))


def radar_prompt(body: RadarClassifyRequest) -> str:
    """Build the user prompt of one radar classification.

    Args:
        body: The validated radar request.

    Returns:
        The course and lecture lines, then every candidate window with its segments.
    """
    windows = [
        "\n".join(
            [
                WINDOW_HEADER.format(
                    number=number,
                    matched=LIST_SEPARATOR.join(str(i) for i in window.matched_indices),
                ),
                *(segment_line(s) for s in window.segments),
            ]
        )
        for number, window in enumerate(body.candidates, start=1)
    ]
    blocks = [
        _header(body.course_name, body.lecture_title),
        section(WINDOWS_SECTION, SECTION_SEPARATOR.join(windows)),
    ]
    return SECTION_SEPARATOR.join(blocks)


def summary_prompt(body: LectureSummaryRequest) -> str:
    """Build the user prompt of a lecture summary, from segments or from chunk summaries.

    Args:
        body: The validated summary request (exactly one mode is set).

    Returns:
        The course and lecture lines, then the segments or the chunk summaries.
    """
    if body.segments:
        content = _segments_section(body.segments)
    else:
        chunks = SUMMARIES.dump_json(body.chunk_summaries).decode()
        content = section(CHUNKS_SECTION, chunks)
    return SECTION_SEPARATOR.join([_header(body.course_name, body.lecture_title), content])


def _radar_hit_line(hit: RadarHitDraft) -> str:
    """Format one radar hit as a short prompt line."""
    return RADAR_HIT_LINE.format(
        index=hit.segment_index, topic=hit.topic, kind=hit.signal_kind.value, quote=hit.quote
    )


def cards_prompt(body: PracticeCardsRequest) -> str:
    """Build the user prompt of the practice cards generation.

    Args:
        body: The validated cards request.

    Returns:
        The course and lecture lines, the summary, the radar hits when any, then the segments.
    """
    blocks = [
        _header(body.course_name, body.lecture_title),
        section(SUMMARY_SECTION, body.summary.model_dump_json()),
    ]
    if body.radar_hits:
        lines = "\n".join(_radar_hit_line(hit) for hit in body.radar_hits)
        blocks.append(section(RADAR_HITS_SECTION, lines))
    blocks.append(_segments_section(body.segments))
    return SECTION_SEPARATOR.join(blocks)


# The keyless offline model's radar cues: a cue in a candidate segment makes it a demo hit.
OFFLINE_RADAR_CUES: dict[str, RadarSignalKind] = {
    "במבחן": RadarSignalKind.EXPLICIT_EXAM,
    "בבחינה": RadarSignalKind.EXPLICIT_EXAM,
    "טעות נפוצה": RadarSignalKind.COMMON_TRAP,
    "שימו לב": RadarSignalKind.EMPHASIS,
    "חשוב מאוד": RadarSignalKind.EMPHASIS,
}
OFFLINE_RADAR_REASON = "הדגמה ממצב לא מקוון: במקטע מופיע הרמז '{cue}'."
OFFLINE_SUMMARY_OVERVIEW = "סיכום הדגמה ממצב לא מקוון של ההרצאה '{title}', ב-{count} נושאים."
OFFLINE_MERGED_OVERVIEW = "סיכום הדגמה מאוחד ממצב לא מקוון של {count} חלקי ההרצאה '{title}'."
OFFLINE_SECTION_TITLE = "נושא {number}"
OFFLINE_CHOICE_PROMPT = 'לפי ההרצאה, איזו טענה מתארת נכון את הנאמר: "{quote}"?'
OFFLINE_RUBRIC_PROMPT = 'הסבירו במילים שלכם ובנימוק מלא את הנאמר בהרצאה: "{quote}".'
