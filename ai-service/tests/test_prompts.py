"""Characterization: prompts and canned answers stay byte-for-byte what the model saw before."""

from kitzur_contracts.ai_stream import LectureAnswerRequest

from app.agents.general import general_agent
from app.agents.lecture import lecture_agent
from app.offline import _offline_output
from app.prompts import lecture_prompt

LECTURE = (
    "ענה על שאלת הסטודנט רק מתוך קטעי ההרצאה שסופקו, בפורמט [S1 |"
    " 12:30 | מרצה] טקסט. אם התשובה נמצאת בקטעים: supported=true,"
    " answer בעברית בשלושה עד חמישה משפטים, citations עם 1 עד 3 פ"
    "ריטים שמשתמשים רק במזהי segment_ref שסופקו וציטוט מילולי קצר"
    " מהקטע (עד 120 תווים), general_answer=null. אם התשובה לא נמצ"
    "את בקטעים: supported=false, answer=null, citations=[], ו-gen"
    "eral_answer תשובת ידע כללי קצרה בעברית (שניים עד שלושה משפטי"
    "ם) שלא מזכירה את ההרצאות."
)
GENERAL = (
    "ענה בעברית, בקצרה (עד ארבעה משפטים), על שאלה של סטודנט. התשו"
    "בה היא ידע כללי ולא ציטוט של המרצה, לכן אל תייחס אותה להרצאו"
    "ת."
)
PROMPT = (
    "שאלה: מה זה git?\n\nקטעי הרצאה:\n[S1 | 00:01:02 | מרצה] גיט שומ"
    "ר היסטוריה\n[S2 | 00:03:04 | סטודנט/ית] ומה עם branch?"
)
OFFLINE_SUPPORTED = (
    '{"supported":true,"answer":"תשובת הדגמה ממצב לא מקוון, על בס'
    'יס הקטע S1 מההרצאה.","citations":[{"segment_ref":"S1","quote'
    '":"גיט שומר היסטוריה"}],"general_answer":null}'
)
OFFLINE_UNSUPPORTED = (
    '{"supported":false,"answer":null,"citations":[],"general_ans'
    'wer":"זו תשובת הדגמה כללית ממצב לא מקוון, ללא מודל שפה אמיתי'
    '."}'
)

BODY = LectureAnswerRequest.model_validate(
    {
        "question": "מה זה git?",
        "segments": [
            {"ref": "S1", "time": "00:01:02", "speaker": "lecturer", "text": "גיט שומר היסטוריה"},
            {"ref": "S2", "time": "00:03:04", "speaker": "student", "text": "ומה עם branch?"},
        ],
    }
)


def test_instructions_unchanged() -> None:
    """Both agents run with exactly the instructions they had before the prompts module."""
    assert [i.instruction for i in lecture_agent._instructions] == [LECTURE]
    assert [i.instruction for i in general_agent._instructions] == [GENERAL]


def test_lecture_prompt_unchanged() -> None:
    """The user prompt for a fixed body is unchanged."""
    assert lecture_prompt(BODY) == PROMPT


def test_offline_answers_unchanged() -> None:
    """The offline demo model answers a fixed prompt exactly as before."""
    assert _offline_output(PROMPT).model_dump_json() == OFFLINE_SUPPORTED
    assert _offline_output("no lines").model_dump_json() == OFFLINE_UNSUPPORTED
