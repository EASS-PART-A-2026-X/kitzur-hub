"""Model-facing texts of the mock exam agents: instructions, user prompts and retry reasons.

Developer note: the user prompt carries the request as one JSON line under a fixed header, so
the real model reads every structural field exactly and the offline model parses the same
line back (``read_request``). The header is defined once here for both sides.
"""

from kitzur_contracts.exam_stream import GenerateQuestionRequest, SolvePartsRequest
from kitzur_contracts.limits import GROUNDING_QUOTE_MAX
from pydantic import BaseModel

from app.prompts import COURSE_HEADER

# Rubric items each rubric part needs (the backend's structure check uses the same bounds).
RUBRIC_ITEMS_MIN = 3
RUBRIC_ITEMS_TOP = 5

REQUEST_HEADER = "נתוני הבקשה (JSON):"
RETRY_HEADER = "הניסיון הקודם נדחה. תקנו במפורש את הבעיה הבאה:"

GENERATE_INSTRUCTIONS = (
    "אתם כותבים שאלה אחת למבחן תרגול באוניברסיטה, בעברית, לפי שאלת תבנית "
    "(template_question). כללי חובה:\n"
    "1. מבנה: העתיקו בדיוק מהתבנית את מזהי הסעיפים ותתי הסעיפים, את ה-label, את הניקוד, "
    "את choose_k, את answer_type ואת final_format. אל תוסיפו ואל תשמיטו סעיפים. סעיף עם "
    "תתי סעיפים אינו מקבל answer_type, ורק תתי הסעיפים שלו נענים.\n"
    "2. מקוריות: כתבו תרחיש עברי חדש ופרמטרים חדשים. אסור להעתיק ניסוח, מספרים או תרחיש "
    "מ-past_exam_excerpt, שמופיע רק כדי להראות סגנון. אל תעתיקו את טקסט ה-pattern של התבנית "
    "כשאלה לסטודנט: הוא רק מתאר מה הסעיף בודק. כתבו לכל סעיף prompt ברור משלו.\n"
    "3. שאלה משותפת: כשיש parent_context, המשיכו את התרחיש של שאלת האב, והפנו ב-stimulus_refs "
    "למזהי הגירויים שלה כפי שהם מופיעים ב-parent_context.stimuli. אל תיצרו אותם מחדש.\n"
    "4. סעיפי פותר: לכל סעיף עלה עם solver_kind שאינו none, כתבו מופע ב-solver_bundles תחת "
    "מזהה גירוי חדש וקצר (למשל s1_knap), מפו part_solvers[מזהה הסעיף] = מזהה המופע, והוסיפו "
    "את המזהה ל-stimulus_refs של הסעיף או של סעיף האב שלו. שני סעיפי תרמיל משתפים מופע אחד. "
    "בחרו פרמטרים שיש להם תשובה יחידה וחד משמעית: בלי שוויון משקלים בהופמן ובפרים, קבוצה "
    "אופטימלית יחידה בתרמיל, וקשת משתנה שאינה גשר בשאלת סף. מלאו final_key מדויק בפורמט "
    "של הסעיף. אל תשכפלו מופע של פותר גם ב-stimuli: השרת מצייר אותו בעצמו.\n"
    f"5. סעיפי rubric: כתבו model_solution מלא ובין {RUBRIC_ITEMS_MIN} ל-{RUBRIC_ITEMS_TOP} "
    "פריטי rubric עם מזהים ייחודיים, שסכום הניקוד שלהם שווה בדיוק לניקוד הסעיף.\n"
    "6. סעיפי choice: 2 עד 6 אפשרויות שונות ו-correct_index נכון. סעיפי final ללא פותר: "
    "final_key מדויק בפורמט final_format, והסבר קצר ב-explanation.\n"
    "7. עיגון: כשיש excerpts, הוסיפו grounding לסעיפים שנלמדו בהרצאה, עם lecture_id, "
    f"segment_index ו-timestamp של הקטע, ו-quote שהוא ציטוט מילולי מדויק מתוך text (עד "
    f"{GROUNDING_QUOTE_MAX} תווים). אל תנסחו מחדש ואל תמציאו ציטוט.\n"
    "8. גירויים אחרים (טקסט, טבלה, גרף, מחרוזת, נוסחה) נכתבים ב-stimuli כנתונים, בלי markup.\n"
    "9. פלט JSON מלא: החזירו תמיד prompt, topic, stimuli (מערך JSON, ריק [] כשאין), "
    "solver_bundles (אובייקט {}), part_solvers (אובייקט {}), ו-parts (מערך הכולל בדיוק את "
    "הסעיפים מ-template_question.parts ובלי אף סעיף נוסף).\n"
    "10. כשיש retry_feedback, תקנו קודם כל את הבעיה שמתוארת בו."
)

SOLVE_INSTRUCTIONS = (
    "אתם פותרים באופן עצמאי סעיפים של שאלת מבחן באוניברסיטה. קראו את השאלה, את הגירויים ואת "
    "הסעיפים, וענו בדיוק על כל מזהה ב-target_part_ids, פעם אחת, בלי מזהים נוספים. לסעיף "
    "choice: answer_type=choice ו-chosen_index, האינדקס (מ-0) של האפשרות הנכונה ב-options. "
    "לסעיף final: answer_type=final ו-final_key בפורמט final_format של הסעיף (number עם value, "
    "sequence עם items, edge_list עם edges, exact_string עם value). חשבו בזהירות."
)

RETRY_REASON_SEPARATOR = "; "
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
OFFLINE_CHOICE_OPTIONS = (
    "האפשרות הנכונה לפי ההגדרה",
    "אפשרות שנכונה רק במקרה פרטי",
    "אפשרות שסותרת את ההגדרה",
    "אף אחת מהאפשרויות",
)


def _request_block(request: BaseModel) -> str:
    """Format a request as the header line and its compact JSON line.

    Args:
        request: The validated request body.

    Returns:
        Two lines: the header and the JSON without unset optional fields.
    """
    return f"{REQUEST_HEADER}\n{request.model_dump_json(exclude_none=True)}"


def generate_prompt(body: GenerateQuestionRequest) -> str:
    """Build the user prompt of one question generation.

    Args:
        body: The validated generation request.

    Returns:
        The course line, the request JSON and, on a retry, the feedback to fix.
    """
    blocks = [f"{COURSE_HEADER}{body.course_name}", _request_block(body)]
    if body.retry_feedback:
        blocks.append(f"{RETRY_HEADER}\n{body.retry_feedback}")
    return "\n\n".join(blocks)


def solve_prompt(body: SolvePartsRequest) -> str:
    """Build the user prompt of an independent solve.

    Args:
        body: The validated solve request (no keys).

    Returns:
        The course line and the request JSON.
    """
    return f"{COURSE_HEADER}{body.course_name}\n\n{_request_block(body)}"


def read_request[R: BaseModel](prompt: str, model: type[R]) -> R:
    """Parse the request JSON line back out of a prompt built here.

    Args:
        prompt: A prompt from ``generate_prompt`` or ``solve_prompt``.
        model: The request model to parse into.

    Returns:
        The request.

    Raises:
        ValueError: The prompt has no request line, or it does not validate.
    """
    lines = prompt.splitlines()
    return model.model_validate_json(lines[lines.index(REQUEST_HEADER) + 1])
