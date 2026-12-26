"""The mock exam user prompts: each request field once, in readable Hebrew sections."""

from kitzur_contracts.exam_stream import GenerateQuestionRequest, SolvePartsRequest
from kitzur_contracts.lecture_analysis import RadarTopicHint

from app import exam_prompts
from app.exam_prompts import generate_prompt, solve_prompt
from tests.helpers import CUSTOM

COURSE = "אלגוריתמים 1"
FEEDBACK = "סעיף c4: סכום הניקוד של ה-rubric שגוי"
PAST_EXAM = "שאלה 1 (30 נקודות):\nנתון גרף לא מכוון."
EXCERPT = {
    "lecture_id": 7,
    "lecture_title": "הרצאה 2: סריקות",
    "segment_index": 4,
    "timestamp": "12:30",
    "text": "ב-BFS סורקים את הגרף לפי שכבות.",
}
PARENT = {
    "template_question_id": "q1",
    "prompt": "רשת כבישים בין ערים.",
    "stimuli": [{"id": "s1", "kind": "text", "title": "רקע", "body": "הכבישים דו כיווניים."}],
}
GENERATE = GenerateQuestionRequest.model_validate(
    {
        "course_name": COURSE,
        "template_question": CUSTOM,
        "parent_context": PARENT,
        "excerpts": [EXCERPT],
        "past_exam_excerpt": PAST_EXAM,
        "retry_feedback": FEEDBACK,
    }
)
SOLVE = SolvePartsRequest.model_validate(
    {
        "course_name": COURSE,
        "prompt": "נתון גרף לא מכוון.",
        "parts": [
            {
                "id": "p1",
                "label": "א",
                "points": 5,
                "prompt": "איזו סריקה מוצאת מסלול קצר ביותר?",
                "answer_type": "choice",
                "options": ["BFS", "DFS"],
            },
            {
                "id": "p2",
                "label": "ב",
                "points": 4.5,
                "answer_type": "final",
                "final_format": "sequence",
                "stimulus_refs": ["s1"],
            },
        ],
        "target_part_ids": ["p1", "p2"],
    }
)


def test_generate_prompt_shows_every_field_once() -> None:
    """The course, the feedback and the prose fields each appear exactly once, unescaped."""
    prompt = generate_prompt(GENERATE)

    assert prompt.startswith(f"קורס: {COURSE}\n\n")
    assert prompt.count(COURSE) == 1
    assert prompt.count(FEEDBACK) == 1
    assert prompt.count(PAST_EXAM) == 1
    assert prompt.count(PARENT["prompt"]) == 1
    assert prompt.endswith(f"{exam_prompts.RETRY_SECTION}:\n{FEEDBACK}")
    assert "\\n" not in prompt
    assert "\\u" not in prompt


def test_generate_prompt_excerpt_line_carries_the_grounding_fields() -> None:
    """A lecture excerpt is one readable line with the ids a grounding copies."""
    prompt = generate_prompt(GENERATE)

    assert (
        "[lecture_id=7 | segment_index=4 | timestamp=12:30 | הרצאה 2: סריקות] "
        "ב-BFS סורקים את הגרף לפי שכבות."
    ) in prompt


def test_generate_prompt_leaves_out_unset_sections() -> None:
    """A first attempt without context shows only the course and the template question."""
    prompt = generate_prompt(GenerateQuestionRequest(course_name=COURSE, template_question=CUSTOM))

    assert exam_prompts.RETRY_SECTION not in prompt
    assert exam_prompts.PARENT_SECTION not in prompt
    assert exam_prompts.EXCERPTS_SECTION not in prompt
    assert exam_prompts.PAST_EXAM_SECTION not in prompt


def test_solve_prompt_lists_parts_readably() -> None:
    """Parts are readable lines with numbered options, and the targets close the prompt."""
    prompt = solve_prompt(SOLVE)

    assert prompt.count(COURSE) == 1
    assert "- p1 | סעיף א | 5 נקודות | choice\n  איזו סריקה מוצאת מסלול קצר ביותר?" in prompt
    assert "  0. BFS\n  1. DFS" in prompt
    assert "- p2 | סעיף ב | 4.5 נקודות | final (sequence) | גירויים: s1" in prompt
    assert prompt.endswith(f"{exam_prompts.TARGETS_SECTION}:\np1, p2")


def test_solve_prompt_shows_the_parent_question_only_when_set() -> None:
    """The parent's text, which may hold the data, comes before the question that builds on it."""
    with_parent = solve_prompt(SOLVE.model_copy(update={"parent_prompt": PARENT["prompt"]}))

    parent = exam_prompts.section(exam_prompts.PARENT_SECTION, PARENT["prompt"])
    assert with_parent.index(parent) < with_parent.index(SOLVE.prompt)
    assert exam_prompts.PARENT_SECTION not in solve_prompt(SOLVE)


RADAR_HINT = {
    "topic": "BFS בגרף ממושקל",
    "hit_count": 3,
    "weight": 0.75,
    "quotes": ["טעות נפוצה היא להפעיל BFS"],
}


def test_generate_prompt_lists_radar_hints_before_the_retry() -> None:
    """Radar hints show topic, count, weight and quotes, ahead of the retry section."""
    request = GENERATE.model_copy(
        update={"radar_hints": [RadarTopicHint.model_validate(RADAR_HINT)]}
    )
    prompt = generate_prompt(request)

    assert exam_prompts.RADAR_GUIDANCE in prompt
    assert "- BFS בגרף ממושקל | 3 אזכורים | משקל 0.75" in prompt
    assert '  "טעות נפוצה היא להפעיל BFS"' in prompt
    assert prompt.index(exam_prompts.RADAR_SECTION) < prompt.index(exam_prompts.RETRY_SECTION)


def test_generate_prompt_without_radar_hints_is_unchanged() -> None:
    """No radar hints: no radar section, and the prompt equals the pre-radar layout."""
    prompt = generate_prompt(GENERATE)

    assert exam_prompts.RADAR_SECTION not in prompt
    assert prompt.endswith(exam_prompts.section(exam_prompts.RETRY_SECTION, FEEDBACK))
    assert exam_prompts.PAST_EXAM_SECTION in prompt
