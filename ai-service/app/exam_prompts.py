"""Model-facing texts of the mock exam agents: instructions, user prompts and retry reasons.

Developer note: the user prompt shows each request field once, in a titled Hebrew section. Only
structured data (the template question, stimuli) is JSON; prose stays plain text. The section
titles are defined once here, so the instructions name exactly the sections the prompt has.
"""

from kitzur_contracts.exam_stream import ExamExcerpt, GenerateQuestionRequest, SolvePartsRequest
from kitzur_contracts.lecture_analysis import RadarTopicHint
from kitzur_contracts.limits import (
    CHOICE_OPTIONS_MAX,
    CHOICE_OPTIONS_MIN,
    EXAM_RUBRIC_ITEMS_MAX,
    EXAM_RUBRIC_ITEMS_MIN,
    GROUNDING_QUOTE_MAX,
)
from kitzur_contracts.messages import LIST_SEPARATOR
from kitzur_contracts.questions import PartPublic
from kitzur_contracts.stimuli import Stimulus
from pydantic import TypeAdapter

from app.prompts import COURSE_HEADER, SOURCE_TEXT_IS_DATA

SECTION_END = ":"
SECTION_SEPARATOR = "\n\n"
TEMPLATE_SECTION = "תבנית השאלה (JSON)"
PARENT_SECTION = "שאלת אב משותפת"
PARENT_STIMULI_SECTION = "גירויי שאלת האב (JSON)"
EXCERPTS_SECTION = "קטעי הרצאה"
PAST_EXAM_SECTION = "קטע ממבחן עבר (לסגנון בלבד)"
RADAR_SECTION = "נושאים שהמרצה סימן למבחן"
RETRY_SECTION = "תיקון נדרש"
QUESTION_SECTION = "שאלה"
STIMULI_SECTION = "גירויים (JSON)"
PARTS_SECTION = "סעיפים"
TARGETS_SECTION = "מזהי הסעיפים לפתרון (target_part_ids)"

EXCERPT_LINE = (
    "[lecture_id={lecture_id} | segment_index={segment_index} | timestamp={timestamp} | "
    "{title}] {text}"
)
PART_INDENT = "  "
PART_LINE = "- {id} | סעיף {label} | {points:g} נקודות"
PART_TYPE = " | {answer_type}"
PART_FORMAT = " ({final_format})"
PART_REFS = " | גירויים: {refs}"
OPTION_LINE = "{index}. {option}"
# Developer note: the radar guidance lives inside its own section, not in the instructions, so a
# request without radar hints sends the exact prompt and instructions recorded before 3.10a.
RADAR_GUIDANCE = (
    "הדגישו בשאלה את תתי הנושאים ומקרי הקצה שהמרצה סימן, לפי המשקל, בלי לשנות את מבנה התבנית:"
)
RADAR_HINT_LINE = "- {topic} | {hit_count} אזכורים | משקל {weight:.2f}"
RADAR_QUOTE_LINE = '  "{quote}"'
STIMULI = TypeAdapter(list[Stimulus])

GENERATE_INSTRUCTIONS = (
    "אתם כותבים שאלה אחת למבחן תרגול באוניברסיטה, בעברית, לפי שאלת תבנית "
    f"(הסעיף '{TEMPLATE_SECTION}'). כללי חובה:\n"
    "1. מבנה: העתיקו בדיוק מהתבנית את מזהי הסעיפים ותתי הסעיפים, את ה-label, את הניקוד, "
    "את choose_k, את answer_type ואת final_format. אל תוסיפו ואל תשמיטו סעיפים. סעיף עם "
    "תתי סעיפים אינו מקבל answer_type, ורק תתי הסעיפים שלו נענים.\n"
    "2. מקוריות: כתבו תרחיש עברי חדש ופרמטרים חדשים. אסור להעתיק ניסוח, מספרים או תרחיש "
    f"מ'{PAST_EXAM_SECTION}', שמופיע רק כדי להראות סגנון. אל תעתיקו את טקסט ה-pattern של "
    "התבנית כשאלה לסטודנט: הוא רק מתאר מה הסעיף בודק. כתבו לכל סעיף prompt ברור משלו.\n"
    f"3. שאלה משותפת: כשיש '{PARENT_SECTION}', המשיכו את התרחיש של שאלת האב, והפנו "
    f"ב-stimulus_refs למזהי הגירויים שלה כפי שהם מופיעים ב'{PARENT_STIMULI_SECTION}'. "
    "אל תיצרו אותם מחדש.\n"
    "4. סעיפי פותר: לכל סעיף עלה עם solver_kind שאינו none, כתבו מופע ב-solver_bundles תחת "
    "מזהה גירוי חדש וקצר (למשל s1_knap), מפו part_solvers[מזהה הסעיף] = מזהה המופע, והוסיפו "
    "את המזהה ל-stimulus_refs של הסעיף או של סעיף האב שלו. שני סעיפי תרמיל משתפים מופע אחד. "
    "בחרו פרמטרים שיש להם תשובה יחידה וחד משמעית: בלי שוויון משקלים בפרים, קבוצה "
    "אופטימלית יחידה בתרמיל, וקשת משתנה שאינה גשר בשאלת סף. ב-BFS וב-DFS רשימת adjacency "
    "סימטרית (גרף לא מכוון: v אצל u אם ורק אם u אצל v) ובלי לולאות עצמיות, והשכנים של כל צומת "
    "רשומים בסדר אלפביתי, ומספרים לפי ערכם (2 לפני 10). כש-visit_all הוא true גם nodes רשומים "
    "בסדר הזה. כתבו ב-prompt של הסעיף שמבקרים בשכנים (ומתחילים מחדש) בסדר הזה. בפרים ובשאלת סף "
    "של עץ פורש מינימלי הגרף קשיר. בשאלת סף בקשו ב-prompt את ערך הסף עצמו: לכל משקל קטן ממנו "
    "הקשת שייכת לכל עץ פורש מינימלי, ומעליו לא. אל תבקשו את המספר השלם הגדול ביותר. הסף הוא "
    "משקל הקשת הכבדה ביותר במסלול החלופי שבו הקשת הזאת קלה ככל האפשר, לא סכום המסלול. "
    "מזהי צמתים ופריטים קצרים, בלי רווחים, פסיקים, סוגריים או מקפים (למשל A, B, v1). "
    "מלאו final_key מדויק בפורמט של הסעיף. אל תשכפלו מופע של "
    "פותר גם ב-stimuli: השרת מצייר אותו בעצמו.\n"
    f"5. סעיפי rubric: כתבו model_solution מלא ובין {EXAM_RUBRIC_ITEMS_MIN} "
    f"ל-{EXAM_RUBRIC_ITEMS_MAX} פריטי rubric עם מזהים ייחודיים, שסכום הניקוד שלהם שווה "
    "בדיוק לניקוד הסעיף.\n"
    f"6. סעיפי choice: {CHOICE_OPTIONS_MIN} עד {CHOICE_OPTIONS_MAX} אפשרויות שונות "
    "ו-correct_index נכון. סעיפי final ללא פותר: final_key מדויק בפורמט final_format, "
    "והסבר קצר ב-explanation.\n"
    f"7. עיגון: כשיש '{EXCERPTS_SECTION}', הוסיפו grounding לסעיפים שנלמדו בהרצאה, עם "
    "lecture_id, segment_index ו-timestamp מכותרת הקטע, ו-quote שהוא ציטוט מילולי מדויק "
    f"מתוך טקסט הקטע (עד {GROUNDING_QUOTE_MAX} תווים). אל תנסחו מחדש ואל תמציאו ציטוט.\n"
    "8. גירויים אחרים (טקסט, טבלה, גרף, מחרוזת, נוסחה) נכתבים ב-stimuli כנתונים, בלי markup.\n"
    "9. פלט JSON מלא: החזירו תמיד prompt, topic, choose_k (כמו בתבנית, null כשאין), stimuli "
    "(מערך JSON, ריק [] כשאין), solver_bundles (אובייקט {}), part_solvers (אובייקט {}), "
    "ו-parts (מערך הכולל בדיוק את הסעיפים מ-parts של התבנית ובלי אף סעיף נוסף).\n"
    f"10. כשיש '{RETRY_SECTION}', תקנו קודם כל את הבעיה שמתוארת בו." + SOURCE_TEXT_IS_DATA
)

SOLVE_INSTRUCTIONS = (
    "אתם פותרים באופן עצמאי סעיפים של שאלת מבחן באוניברסיטה. קראו את השאלה, את הגירויים ואת "
    f"הסעיפים, וכשיש '{PARENT_SECTION}' גם את התרחיש והנתונים שבה. ענו בדיוק על כל מזהה "
    f"ב'{TARGETS_SECTION}', פעם אחת, בלי מזהים נוספים. לסעיף "
    "choice: answer_type=choice ו-chosen_index, האינדקס (מ-0) של האפשרות הנכונה ברשימת "
    "האפשרויות של הסעיף. לסעיף final: answer_type=final ו-final_key בפורמט שבסוגריים ליד "
    "הסעיף (number עם value, sequence עם items, edge_list עם edges, exact_string עם value). "
    "ב-number השאירו תמיד tolerance=0. חשבו בזהירות." + SOURCE_TEXT_IS_DATA
)

RETRY_CHOOSE_K = "choose_k must be {expected}, as in the template, not {got}"
RETRY_PART_SHAPE = (
    "parts must follow the template exactly (id, label, points, answer_type, final_format, "
    "sub_parts): expected {expected}, got {got}"
)
RETRY_NO_BUNDLE = "part {part_id} ({solver}) needs part_solvers[{part_id}] naming a solver bundle"
RETRY_WRONG_BUNDLE = "part {part_id} ({solver}) needs a {expected} bundle, not {got}"
RETRY_BUNDLE_NOT_SHOWN = (
    "part {part_id} must list bundle {bundle} in its own or its parent part's stimulus_refs"
)
RETRY_RUBRIC_SIZE = "part {part_id} needs {low} to {high} rubric items, not {count}"
RETRY_ANSWER_TARGETS = "answer exactly the target parts {expected}; you answered {got}"
RETRY_ANSWER_TYPE = "part {part_id} is a {expected} part, not {got}"
RETRY_CHOICE_INDEX = "part {part_id}: chosen_index must be below {count}"
RETRY_FINAL_FORMAT = "part {part_id}: final_key must be in the {expected} format"

# The keyless offline model's generic question texts, for templates that are not the demo exam.
OFFLINE_QUESTION_PROMPT = "שאלת תרגול בנושא {topic}. ענו על הסעיפים לפי הנתונים."
OFFLINE_PART_PROMPT = "סעיף {label}: פתרו לפי הנתונים בשאלה והסבירו בקצרה."
OFFLINE_EXPLANATION = "פתרון הדגמה ממצב לא מקוון."
OFFLINE_MODEL_SOLUTION = "פתרון לדוגמה ממצב לא מקוון: מגדירים, מחשבים ומנמקים כל שלב."
OFFLINE_RUBRIC_TEXTS = (
    "הגדרה נכונה של המושגים בסעיף",
    "חישוב או טיעון מרכזי נכון",
    "נימוק מלא של המסקנה",
)


def section(title: str, body: str) -> str:
    """Format one titled prompt section.

    Args:
        title: The section title.
        body: The section text.

    Returns:
        The title line and the body below it.
    """
    return f"{title}{SECTION_END}\n{body}"


def _excerpt_line(excerpt: ExamExcerpt) -> str:
    """Format one lecture excerpt as a line with the fields a grounding copies.

    Args:
        excerpt: The excerpt.

    Returns:
        The excerpt's ids, timestamp and title in brackets, then its text.
    """
    return EXCERPT_LINE.format(
        lecture_id=excerpt.lecture_id,
        segment_index=excerpt.segment_index,
        timestamp=excerpt.timestamp,
        title=excerpt.lecture_title,
        text=excerpt.text,
    )


def _radar_lines(hint: RadarTopicHint) -> list[str]:
    """Format one radar topic hint and its sample quotes.

    Args:
        hint: The course-level radar topic.

    Returns:
        The topic line with its count and weight, then one line per quote.
    """
    head = RADAR_HINT_LINE.format(topic=hint.topic, hit_count=hint.hit_count, weight=hint.weight)
    return [head, *(RADAR_QUOTE_LINE.format(quote=quote) for quote in hint.quotes)]


def generate_prompt(body: GenerateQuestionRequest) -> str:
    """Build the user prompt of one question generation.

    Args:
        body: The validated generation request.

    Returns:
        The course line and one section per field the request sets.
    """
    blocks = [
        f"{COURSE_HEADER}{body.course_name}",
        section(TEMPLATE_SECTION, body.template_question.model_dump_json(exclude_none=True)),
    ]
    parent = body.parent_context
    if parent is not None:
        blocks.append(section(PARENT_SECTION, parent.prompt))
        if parent.stimuli:
            stimuli = STIMULI.dump_json(parent.stimuli, exclude_none=True).decode()
            blocks.append(section(PARENT_STIMULI_SECTION, stimuli))
    if body.excerpts:
        lines = "\n".join(_excerpt_line(excerpt) for excerpt in body.excerpts)
        blocks.append(section(EXCERPTS_SECTION, lines))
    if body.past_exam_excerpt:
        blocks.append(section(PAST_EXAM_SECTION, body.past_exam_excerpt))
    if body.radar_hints:
        lines = [RADAR_GUIDANCE, *(row for hint in body.radar_hints for row in _radar_lines(hint))]
        blocks.append(section(RADAR_SECTION, "\n".join(lines)))
    if body.retry_feedback:
        blocks.append(section(RETRY_SECTION, body.retry_feedback))
    return SECTION_SEPARATOR.join(blocks)


def _part_lines(part: PartPublic, indent: str = "") -> list[str]:
    """Format a public part and its sub-parts as readable lines.

    Args:
        part: The part, without its key.
        indent: The indent of this nesting level.

    Returns:
        A header line (id, label, points, answer type, format, stimuli), the prompt, the
        numbered options, then the sub-parts one level deeper.
    """
    header = PART_LINE.format(id=part.id, label=part.label, points=part.points)
    if part.answer_type is not None:
        header += PART_TYPE.format(answer_type=part.answer_type.value)
    if part.final_format is not None:
        header += PART_FORMAT.format(final_format=part.final_format.value)
    if part.stimulus_refs:
        header += PART_REFS.format(refs=LIST_SEPARATOR.join(part.stimulus_refs))
    inner = indent + PART_INDENT
    lines = [indent + header]
    if part.prompt:
        lines.append(inner + part.prompt)
    lines += [
        inner + OPTION_LINE.format(index=index, option=option)
        for index, option in enumerate(part.options)
    ]
    for sub in part.sub_parts:
        lines += _part_lines(sub, inner)
    return lines


def solve_prompt(body: SolvePartsRequest) -> str:
    """Build the user prompt of an independent solve.

    Args:
        body: The validated solve request (no keys).

    Returns:
        The course line, the parent question's text when set, the question, its stimuli, its
        parts and the parts to answer.
    """
    blocks = [f"{COURSE_HEADER}{body.course_name}"]
    if body.parent_prompt:
        blocks.append(section(PARENT_SECTION, body.parent_prompt))
    blocks.append(section(QUESTION_SECTION, body.prompt))
    if body.stimuli:
        stimuli = STIMULI.dump_json(body.stimuli, exclude_none=True).decode()
        blocks.append(section(STIMULI_SECTION, stimuli))
    parts = [line for part in body.parts for line in _part_lines(part)]
    blocks.append(section(PARTS_SECTION, "\n".join(parts)))
    blocks.append(section(TARGETS_SECTION, LIST_SEPARATOR.join(body.target_part_ids)))
    return SECTION_SEPARATOR.join(blocks)
