"""Model-facing texts of the lecture summary agents: chunk sections, then overview and glossary.

Developer note: the section rules follow the original Kitzur extension's system prompt (a student
who missed the lecture learns it from the notes, real examples kept, transcription noise
dropped). Sections are tied to the transcript by the segment where the topic starts, not by a
verbatim quote, so the model writes explanations instead of hunting for quotable lines.
"""

from kitzur_contracts.lecture_stream import LectureSummaryRequest, SummaryOverviewRequest
from kitzur_contracts.lecture_summary import SummarySectionDraft
from kitzur_contracts.limits import (
    CHUNK_ADMIN_MAX,
    CHUNK_CLASS_QA_MAX,
    CHUNK_NOTES_MAX,
    GLOSSARY_TERMS_MAX,
    NOTE_GROUPS_MAX,
    SELF_CHECK_MAX,
    SUMMARY_ADMIN_MAX,
    SUMMARY_FLOW_STEPS_MAX,
    SUMMARY_FLOW_STEPS_MIN,
    SUMMARY_HOW_MAX,
    SUMMARY_WHAT_MAX,
)
from pydantic import TypeAdapter

from app.exam_prompts import SECTION_SEPARATOR, section
from app.lecture_prompts import lecture_header, segments_section
from app.prompts import SOURCE_TEXT_IS_DATA

SECTIONS_SECTION = "נושאי ההרצאה (JSON)"
SECTIONS_SHARE = (
    "כתבו לכל היותר {count} sections לקטע הזה. אם יש בו יותר נושאים, אחדו נושאים קרובים "
    "לאותו section במקום לדלג על נושא."
)
SECTIONS = TypeAdapter(list[SummarySectionDraft])
ADMIN_SECTION = "לוגיסטיקה שנאספה מהקטעים (JSON)"
NOTES_SECTION = "הערות המרצה שנאספו מהקטעים (JSON)"
LINES = TypeAdapter(list[str])
# The overview asks for a few note headings and enough self-check pairs to cover the lecture.
NOTE_GROUPS_MIN = 2
SELF_CHECK_MIN = 8

_HEBREW_ONLY = "כתבו כל ערך בעברית בלבד. מונחים טכניים, שמות מוצרים ושמות של אנשים נשארים באנגלית. "
_TRANSCRIPT_NOTES = (
    "התמליל אוטומטי ורועש: הסיקו את הכוונה מההקשר, החזירו מונחים טכניים שתועתקו לעברית לכתיב "
    "האנגלי התקני ('דאטה בייס' הוא Database, 'קומיט' הוא commit), אל תסמכו על שיוך הדוברים, "
    "והתעלמו ממילות מילוי ומשיחת חולין. "
)

SUMMARY_INSTRUCTIONS = (
    "אתם עוזרי הוראה מנוסים. אתם מקבלים קטע אחד מתמליל של הרצאה אוניברסיטאית וכותבים ממנו "
    "חומר לימוד, עבור סטודנט שלא היה בשיעור וצריך להבין כל מה שפספס. "
    + _HEBREW_ONLY
    + _TRANSCRIPT_NOTES
    + "חלקו את הקטע ל-sections, נושא לימודי אחד בכל section, לפי סדר ההרצאה. הקטע יכול "
    "להתחיל או להסתיים באמצע נושא: כתבו את מה שיש בו. לכל section: title קצר וענייני; "
    f"what, משפט פתיחה אחד בלבד (עד {SUMMARY_WHAT_MAX} תווים) עם ההגדרה או הטענה המרכזית "
    "של הנושא; why, שורה אחת: למה זה חשוב או איזו בעיה זה פותר, כפי שעולה מההרצאה; "
    f"how, רשימה של 1 עד {SUMMARY_HOW_MAX} נקודות קצרות וקונקרטיות עם כל הפירוט: "
    "ההגדרות, המספרים, הנוסחאות, שמות הקוד והערכים בדיוק כפי שנאמרו; "
    "example, רק כשבהרצאה הוצגה דוגמה, הדגמה, באג או מקרה אמיתי: problem (מה הבעיה או "
    "הקלט), solution (מה עשו ומה יצא, עם הערכים האמיתיים) ו-takeaway (מה לוקחים מזה), "
    f"אחרת null; flow, רק כשיש תהליך מסודר של {SUMMARY_FLOW_STEPS_MIN} עד "
    f"{SUMMARY_FLOW_STEPS_MAX} שלבים: label ו-steps, תוויות קצרות של כמה מילים, אחרת null; "
    "ו-segment_index של המקטע שבו הנושא מתחיל, מתוך המקטעים שקיבלתם בלבד. "
    "מחוץ ל-sections החזירו שלוש רשימות, ריקות אם אין בקטע דבר כזה: "
    f"admin, עד {CHUNK_ADMIN_MAX} נקודות קצרות של לוגיסטיקה (הגשות, מועדים, בחנים, מה "
    "בשיעור הבא, נוכחות, ציון), עם התאריכים והמספרים שנאמרו; "
    f"class_qa, עד {CHUNK_CLASS_QA_MAX} שאלות אמיתיות שסטודנטים שאלו בשיעור, כל אחת עם "
    "question ועם answer, התשובה שהמרצה נתן; "
    f"lecturer_notes, עד {CHUNK_NOTES_MAX} טיפים, אזהרות והמלצות של המרצה שאינם תוכן הנושא "
    "עצמו (למשל 'זה יופיע במבחן', 'אל תעתיקו קוד מ-ChatGPT בלי להבין'). "
    "כתבו בנקודות ענייניות ולא כסיפור, בלי 'המרצה אמר' או 'המרצה סיפר ש...', בלי לחזור על "
    "אותה עובדה פעמיים, ואל תמציאו דבר שלא נאמר. אם משהו תוקן במהלך השיעור, כתבו את "
    "הגרסה המתוקנת. "
    'החזירו JSON בלבד: {"sections": [...], "admin": [...], "class_qa": [...], '
    '"lecturer_notes": [...]}.' + SOURCE_TEXT_IS_DATA
)

OVERVIEW_INSTRUCTIONS = (
    "אתם מקבלים את כל נושאי ההרצאה שכבר נכתבו, לפי הסדר, ואת רשימות הלוגיסטיקה וההערות של "
    "המרצה שנאספו מכל קטעי התמליל, וכותבים מהם את סיכום ההרצאה. "
    + _HEBREW_ONLY
    + "overview: פסקה אחת של שלושה עד חמישה משפטים שמסבירה על מה ההרצאה, מה הרעיון המרכזי "
    "ואיך הנושאים מתחברים, בלי לחזור על כל נושא. glossary: עד "
    f"{GLOSSARY_TERMS_MAX} מונחים טכניים שסטודנט לא מכיר מראש ושמופיעים בנושאים, כל אחד "
    "עם term ו-definition קצרה של משפט אחד. אל תכניסו מילים בסיסיות או תעתיקים עבריים של "
    f"מונחים. admin: עד {SUMMARY_ADMIN_MAX} נקודות לוגיסטיקה מתוך רשימת הלוגיסטיקה, לפי "
    "סדר ההרצאה, כשכל פריט שחוזר או אומר אותו דבר מופיע פעם אחת בלבד ופריטים משלימים "
    f"מאוחדים לנקודה אחת. lecturer_notes: ההערות של המרצה מקובצות תחת {NOTE_GROUPS_MIN} עד "
    f"{NOTE_GROUPS_MAX} כותרות קצרות, כל קבוצה עם heading ועם items, בלי כפילויות; אם אין "
    f"הערות, רשימה ריקה. self_check: {SELF_CHECK_MIN} עד {SELF_CHECK_MAX} זוגות של question "
    "ו-answer שבודקים הבנה של הנושאים (למה, איך, מה ההבדל, מה יקרה אם), לא שינון של פרטים "
    "שוליים, עם תשובה קצרה ומדויקת מתוך הנושאים. אל תמציאו דבר שאין בחומר שקיבלתם. "
    'החזירו JSON בלבד: {"overview": ..., "glossary": [...], "admin": [...], '
    '"lecturer_notes": [...], "self_check": [...]}.' + SOURCE_TEXT_IS_DATA
)


def summary_prompt(body: LectureSummaryRequest) -> str:
    """Build the user prompt of one chunk's summary sections.

    Args:
        body: The validated chunk request.

    Returns:
        The course and lecture lines, the chunk's share of sections, then its segments.
    """
    header = lecture_header(body.course_name, body.lecture_title)
    share = SECTIONS_SHARE.format(count=body.max_sections)
    return SECTION_SEPARATOR.join([header, share, segments_section(body.segments)])


def overview_prompt(body: SummaryOverviewRequest) -> str:
    """Build the user prompt of the overview and glossary call.

    Args:
        body: The validated overview request.

    Returns:
        The course and lecture lines, every section as JSON, then the raw admin and lecturer
        note lists gathered from the chunks.
    """
    sections = SECTIONS.dump_json(body.sections).decode()
    header = lecture_header(body.course_name, body.lecture_title)
    return SECTION_SEPARATOR.join(
        [
            header,
            section(SECTIONS_SECTION, sections),
            section(ADMIN_SECTION, LINES.dump_json(body.admin).decode()),
            section(NOTES_SECTION, LINES.dump_json(body.lecturer_notes).decode()),
        ]
    )


# The keyless offline model's summary texts.
OFFLINE_SECTION_TITLE = "נושא {number}"
OFFLINE_WHY = "הדגמה ממצב לא מקוון: הנושא נאמר בהרצאה בזמן {timestamp}."
OFFLINE_EXAMPLE_TAKEAWAY = "הדגמה ממצב לא מקוון: כך נראה בלוק דוגמה."
OFFLINE_FLOW_LABEL = "סדר הדברים בהרצאה"
OFFLINE_FLOW_STEP = "מקטע {timestamp}"
OFFLINE_OVERVIEW = "סיכום הדגמה ממצב לא מקוון של ההרצאה '{title}', ב-{count} נושאים."
OFFLINE_GLOSSARY_DEFINITION = "הדגמה ממצב לא מקוון: נושא שנכתב עליו section."
OFFLINE_ADMIN = "הדגמה ממצב לא מקוון: הודעה לוגיסטית מהקטע שמתחיל ב-{timestamp}."
OFFLINE_CLASS_QUESTION = "הדגמה ממצב לא מקוון: מה נאמר בזמן {timestamp}?"
OFFLINE_NOTE = "הדגמה ממצב לא מקוון: טיפ של המרצה מהקטע שמתחיל ב-{timestamp}."
OFFLINE_NOTES_HEADING = "טיפים מההרצאה"
OFFLINE_SELF_CHECK_QUESTION = "מה המשפט המרכזי של '{title}'?"
