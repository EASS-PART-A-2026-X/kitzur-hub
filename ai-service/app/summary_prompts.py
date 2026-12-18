"""Model-facing texts of the lecture summary agents: chunk sections, then overview and glossary.

Developer note: the section rules follow the original Kitzur extension's system prompt (a student
who missed the lecture learns it from the notes, real examples kept, transcription noise
dropped). Sections are tied to the transcript by the segment where the topic starts, not by a
verbatim quote, so the model writes explanations instead of hunting for quotable lines.
"""

from kitzur_contracts.lecture_stream import LectureSummaryRequest, SummaryOverviewRequest
from kitzur_contracts.lecture_summary import SummarySectionDraft
from kitzur_contracts.limits import (
    GLOSSARY_TERMS_MAX,
    SUMMARY_FLOW_STEPS_MAX,
    SUMMARY_FLOW_STEPS_MIN,
    SUMMARY_HOW_MAX,
)
from pydantic import TypeAdapter

from app.exam_prompts import SECTION_SEPARATOR, section
from app.lecture_prompts import lecture_header, segments_section

SECTIONS_SECTION = "נושאי ההרצאה (JSON)"
SECTIONS_SHARE = (
    "כתבו לכל היותר {count} sections לקטע הזה. אם יש בו יותר נושאים, אחדו נושאים קרובים "
    "לאותו section במקום לדלג על נושא."
)
SECTIONS = TypeAdapter(list[SummarySectionDraft])

_HEBREW_ONLY = "כתבו כל ערך בעברית בלבד. מונחים טכניים, שמות מוצרים ושמות של אנשים נשארים באנגלית. "
_TRANSCRIPT_NOTES = (
    "התמליל אוטומטי ורועש: הסיקו את הכוונה מההקשר, החזירו מונחים טכניים שתועתקו לעברית לכתיב "
    "האנגלי התקני ('דאטה בייס' הוא Database, 'קומיט' הוא commit), אל תסמכו על שיוך הדוברים, "
    "והתעלמו ממילות מילוי, משיחת חולין ומלוגיסטיקה (הגשות ומועדים מטופלים בנפרד). "
)

SUMMARY_INSTRUCTIONS = (
    "אתם עוזרי הוראה מנוסים. אתם מקבלים קטע אחד מתמליל של הרצאה אוניברסיטאית וכותבים ממנו "
    "חומר לימוד, עבור סטודנט שלא היה בשיעור וצריך להבין כל מה שפספס. "
    + _HEBREW_ONLY
    + _TRANSCRIPT_NOTES
    + "חלקו את הקטע ל-sections, נושא לימודי אחד בכל section, לפי סדר ההרצאה. הקטע יכול "
    "להתחיל או להסתיים באמצע נושא: כתבו את מה שיש בו. לכל section: title קצר וענייני; "
    "what, פסקה שמסבירה מה הנושא ומה נאמר עליו, עם ההגדרות, המספרים, הנוסחאות והשמות "
    "בדיוק כפי שנאמרו ובהקשרם; why, למה זה חשוב או איזו בעיה זה פותר, כפי שעולה מההרצאה; "
    f"how, רשימה של 1 עד {SUMMARY_HOW_MAX} צעדים או נקודות מעשיות שמסבירות איך זה עובד; "
    "example, רק כשבהרצאה הוצגה דוגמה, הדגמה, באג או מקרה אמיתי: problem (מה הבעיה או "
    "הקלט), solution (מה עשו ומה יצא, עם הערכים האמיתיים) ו-takeaway (מה לוקחים מזה), "
    f"אחרת null; flow, רק כשיש תהליך מסודר של {SUMMARY_FLOW_STEPS_MIN} עד "
    f"{SUMMARY_FLOW_STEPS_MAX} שלבים: label ו-steps, תוויות קצרות של כמה מילים, אחרת null; "
    "ו-segment_index של המקטע שבו הנושא מתחיל, מתוך המקטעים שקיבלתם בלבד. כתבו בנקודות "
    "ענייניות ולא כסיפור ('המרצה סיפר ש...'), בלי לחזור על אותה עובדה פעמיים, ואל תמציאו "
    "דבר שלא נאמר. אם משהו תוקן במהלך השיעור, כתבו את הגרסה המתוקנת. "
    'החזירו JSON בלבד: {"sections": [...]}.'
)

OVERVIEW_INSTRUCTIONS = (
    "אתם מקבלים את כל נושאי ההרצאה שכבר נכתבו, לפי הסדר, וכותבים שני דברים. "
    + _HEBREW_ONLY
    + "overview: פסקה אחת של שלושה עד חמישה משפטים שמסבירה על מה ההרצאה, מה הרעיון המרכזי "
    "ואיך הנושאים מתחברים, בלי לחזור על כל נושא. glossary: עד "
    f"{GLOSSARY_TERMS_MAX} מונחים טכניים שסטודנט לא מכיר מראש ושמופיעים בנושאים, כל אחד "
    "עם term ו-definition קצרה של משפט אחד. אל תכניסו מילים בסיסיות או תעתיקים עבריים של "
    "מונחים. אל תמציאו דבר שאין בנושאים. "
    'החזירו JSON בלבד: {"overview": ..., "glossary": [...]}.'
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
        The course and lecture lines, then every section as JSON.
    """
    sections = SECTIONS.dump_json(body.sections).decode()
    header = lecture_header(body.course_name, body.lecture_title)
    return SECTION_SEPARATOR.join([header, section(SECTIONS_SECTION, sections)])


# The keyless offline model's summary texts.
OFFLINE_SECTION_TITLE = "נושא {number}"
OFFLINE_WHY = "הדגמה ממצב לא מקוון: הנושא נאמר בהרצאה בזמן {timestamp}."
OFFLINE_EXAMPLE_TAKEAWAY = "הדגמה ממצב לא מקוון: כך נראה בלוק דוגמה."
OFFLINE_FLOW_LABEL = "סדר הדברים בהרצאה"
OFFLINE_FLOW_STEP = "מקטע {timestamp}"
OFFLINE_OVERVIEW = "סיכום הדגמה ממצב לא מקוון של ההרצאה '{title}', ב-{count} נושאים."
OFFLINE_GLOSSARY_DEFINITION = "הדגמה ממצב לא מקוון: נושא שנכתב עליו section."
