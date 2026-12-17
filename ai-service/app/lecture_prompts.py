"""Model-facing texts of the lecture analysis agents: instructions, user prompts, retry reasons.

Developer note: every segment is shown with its real ``segment_index`` in one line format, so the
instructions, the prompt and the grounding validator all speak about the same numbers.
"""

from kitzur_contracts.enums import RadarSignalKind, TaskKind
from kitzur_contracts.lecture_analysis import LectureSummaryDraft, RadarHitDraft
from kitzur_contracts.lecture_stream import (
    LectureSummaryRequest,
    LectureTasksRequest,
    PracticeCardsRequest,
    RadarClassifyRequest,
    TranscriptSegmentInput,
)
from kitzur_contracts.limits import (
    CHOICE_OPTIONS_MAX,
    CHOICE_OPTIONS_MIN,
    GROUNDING_QUOTE_MAX,
    LECTURE_CARDS_MAX,
    LECTURE_CARDS_MIN,
    LECTURE_TASKS_MAX,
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

# A flashcard practice card is worth one point.
CARD_POINTS = 1.0
CARD_PART_ID = "p1"
CARD_PART_LABEL = "א"
# Preferred option count for crisp flashcard multiple-choice cards.
FLASHCARD_OPTIONS = 4

LECTURE_HEADER = "הרצאה: "
LECTURE_DATE_HEADER = "תאריך ההרצאה: "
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
TASK_KINDS = LIST_SEPARATOR.join(kind.value for kind in TaskKind)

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
    f"אתם כותבים {LECTURE_CARDS_MIN} עד {LECTURE_CARDS_MAX} כרטיסיות תרגול אמריקאיות (רב-ברירה) "
    "בעברית מתוך הרצאה אוניברסיטאית, בסגנון פלאשקארד מהיר וחד שבודק הבנה של החומר החשוב ביותר. "
    f"העדיפו את הנושאים שב'{RADAR_HITS_SECTION}' ואחריהם את הנושאים שב'{SUMMARY_SECTION}'. "
    "לכל כרטיסייה: prompt (שאלה קצרה וממוקדת, לא מטלת חיבור), topic קצר, segment_index של "
    f"המקטע שעליו הכרטיסייה מבוססת מתוך '{SEGMENTS_SECTION}' בלבד, quote ציטוט מילולי מדויק "
    f"מאותו מקטע (עד {QUOTE_MAX} תווים), ו-part אחד מסוג {AnswerType.CHOICE.value} בלבד בלי "
    f"sub_parts: id={CARD_PART_ID}, label={CARD_PART_LABEL}, points={CARD_POINTS:g}, "
    f"answer_type={AnswerType.CHOICE.value}, grounding=null, {FLASHCARD_OPTIONS} options קצרות "
    f"ושונות (בין {CHOICE_OPTIONS_MIN} ל-{CHOICE_OPTIONS_MAX}) שכולן סבירות אך רק אחת נכונה, "
    "correct_index נכון, ו-explanation קצר וברור (משפט אחד עד שניים) שמסביר למה התשובה נכונה. "
    f"אל תשתמשו ב-{AnswerType.RUBRIC.value} או ב-{AnswerType.FINAL.value}. "
    "דלגו על פתיחה, ברכות, שיחת חולין ולוגיסטיקה: כל כרטיסייה בודקת תוכן של החומר. כל "
    "option מנוסחת לגופו של עניין, בלי אפשרויות כלליות כמו 'אף אחת מהאפשרויות' או "
    "'האפשרות הנכונה לפי ההגדרה'. "
    'החזירו JSON בלבד: {"cards": [...]}.'
)

TASKS_INSTRUCTIONS = (
    "אתם מחלצים משימות, הגשות, תרגילי בית, פרויקטים, בחנים, מבחנים או חובות קריאה שהמרצה "
    f"מטיל על הסטודנטים בתוך '{SEGMENTS_SECTION}'. החזירו רק משימות אמיתיות וקונקרטיות שהסטודנט "
    "צריך לבצע או להגיש (לא שאלות הבנה כלליות, לא הערות כלליות כמו 'תחזרו על החומר בבית', ולא "
    f"נושאים שהמרצה אומר שאין צורך לעשות). עד {LECTURE_TASKS_MAX} משימות. לכל משימה: title קצר "
    "וברור בעברית שאומר מה צריך לעשות (למשל 'פרויקט: שלושה מיקרוסרוויסים', לא כותרת כללית כמו "
    f"'משימה מההרצאה'), kind אחד מ: {TASK_KINDS}, due_at בפורמט ISO מקומי (YYYY-MM-DDTHH:MM:SS) "
    "רק אם המרצה ציין תאריך ברור או שניתן לחשב תאריך מדויק לפי תאריך ההרצאה (אחרת null, לעולם "
    "אל תמציאו תאריך), weight_pct (0 עד 100) רק אם נאמר אחוז מהציון (אחרת null), segment_index "
    f"מתוך '{SEGMENTS_SECTION}' בלבד, ו-quote ציטוט מילולי מדויק של המשפט או המשפטים במקטע שבהם "
    f"המרצה מתאר את המשימה עצמה, לא תחילת המקטע (עד {GROUNDING_QUOTE_MAX} תווים). "
    'אם אין משימות מפורשות בהרצאה, החזירו {"tasks": []}. החזירו JSON בלבד: {"tasks": [...]}.'
)

RETRY_REASON_SEPARATOR = "; "
RETRY_UNKNOWN_SEGMENT = (
    "unknown segment_index {unknown}; use only segment_index values shown in the prompt"
)
RETRY_NOT_VERBATIM = (
    "quote for segment_index {indices} is not verbatim from that segment; copy its exact words"
)
RETRY_CARDS_COUNT = "write {low} to {high} cards, not {count}"
RETRY_WEAK_CARDS = (
    "cards on segment_index {indices} quote small talk, offer generic options or miss their "
    "segment's content; write cards on lecture content with options specific to it"
)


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


def tasks_prompt(body: LectureTasksRequest) -> str:
    """Build the user prompt for extracting tasks and deadlines from lecture segments.

    Args:
        body: The validated lecture tasks request.

    Returns:
        Course, lecture, optional held-on date, and the candidate transcript segments.
    """
    header = _header(body.course_name, body.lecture_title)
    if body.held_on is not None:
        header = f"{header}\n{LECTURE_DATE_HEADER}{body.held_on.isoformat()}"
    return SECTION_SEPARATOR.join([header, _segments_section(body.segments)])


# The keyless offline model's radar cues: a cue in a candidate segment makes it a demo hit.
OFFLINE_RADAR_CUES: dict[str, RadarSignalKind] = {
    "במבחן": RadarSignalKind.EXPLICIT_EXAM,
    "בבחינה": RadarSignalKind.EXPLICIT_EXAM,
    "טעות נפוצה": RadarSignalKind.COMMON_TRAP,
    "שימו לב": RadarSignalKind.EMPHASIS,
    "חשוב מאוד": RadarSignalKind.EMPHASIS,
}
# Phrasings a lecturer uses to assign work. Bare nouns like "פרויקט" or "מטלה" also appear in
# passing ("על איזה פרויקט"), so they made false demo tasks.
OFFLINE_TASK_CUES: dict[str, TaskKind] = {
    "תרגיל בית": TaskKind.HOMEWORK,
    "שיעורי בית": TaskKind.HOMEWORK,
    "להגשה": TaskKind.HOMEWORK,
    "להגיש": TaskKind.HOMEWORK,
    "אתם צריכים לתת": TaskKind.HOMEWORK,
    "יהיה לכם פה": TaskKind.PROJECT,
    "בוחן": TaskKind.QUIZ,
}
OFFLINE_RADAR_REASON = "הדגמה ממצב לא מקוון: במקטע מופיע הרמז '{cue}'."
OFFLINE_SUMMARY_OVERVIEW = "סיכום הדגמה ממצב לא מקוון של ההרצאה '{title}', ב-{count} נושאים."
OFFLINE_MERGED_OVERVIEW = "סיכום הדגמה מאוחד ממצב לא מקוון של {count} חלקי ההרצאה '{title}'."
OFFLINE_SECTION_TITLE = "נושא {number}"
OFFLINE_CHOICE_PROMPT = "איזה מהמשפטים הבאים נאמר בהרצאה בזמן {timestamp}?"
OFFLINE_CHOICE_EXPLANATION = "את המשפט הזה המרצה אמר בזמן {timestamp}."
