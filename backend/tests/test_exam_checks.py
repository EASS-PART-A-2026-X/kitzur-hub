"""Stage 3.8a: the pure checks of a generated question and the exam plan, one rule at a time."""

from typing import Any

import pytest
from kitzur_contracts.exam_stream import ExamExcerpt
from kitzur_contracts.mock_exams import GeneratedQuestionDraft
from kitzur_contracts.questions import PartSpec
from kitzur_contracts.templates import ExamTemplateSpec, TemplateQuestion

from app.pipelines.mock_exam.assembly import (
    DEFAULT_TITLE,
    next_default_title,
    required_questions,
)
from app.pipelines.mock_exam.checks import (
    MIN_NO_COPY_NGRAMS,
    QuestionRejected,
    check_no_copy,
    check_structure,
    count_citations,
    ground_parts,
    phrases,
)
from app.pipelines.mock_exam.double_solve import double_solve_targets, drop_parts
from tests.mock_exam_helpers import COPIED_PROMPT, PAST_EXAM, QUOTE, SPEC, drafts

LECTURE_ID = 3
EXCERPT = ExamExcerpt(
    lecture_id=LECTURE_ID,
    lecture_title="L",
    segment_index=0,
    timestamp="01:10",
    text=f"so {QUOTE} works",
)


def _template(question_id: str) -> TemplateQuestion:
    """Return one question of the test template."""
    return ExamTemplateSpec.model_validate(SPEC).questions[int(question_id[1:]) - 1]


def _draft(question_id: str, **changes: Any) -> GeneratedQuestionDraft:
    """Return a valid draft of one question, with top-level fields replaced."""
    return GeneratedQuestionDraft.model_validate({**drafts(LECTURE_ID)[question_id], **changes})


@pytest.mark.parametrize(
    ("question_id", "changes", "reason"),
    [
        ("q3", {"choose_k": None}, "choose_k must be 1"),
        ("q4", {"parts": drafts(LECTURE_ID)["q3"]["parts"]}, "Parts must be exactly q4a[]"),
    ],
)
def test_structure_rejects_a_different_shape(
    question_id: str, changes: dict[str, Any], reason: str
) -> None:
    """A draft with another counting rule or other parts is sent back with the expected shape."""
    with pytest.raises(QuestionRejected, match=reason.replace("[", r"\[").replace("]", r"\]")):
        check_structure(_template(question_id), _draft(question_id, **changes), set())


def test_structure_rejects_another_answer_type_or_points() -> None:
    """A part answered another way, or worth other points, is sent back with the expected ones."""
    q3 = drafts(LECTURE_ID)["q3"]
    q3["parts"][0] = {**q3["parts"][1], "id": "q3a", "label": "q3a"}
    with pytest.raises(QuestionRejected, match="'q3a' must be answered as final"):
        check_structure(_template("q3"), GeneratedQuestionDraft.model_validate(q3), set())
    q4 = drafts(LECTURE_ID)["q4"]
    q4["parts"][0]["points"] = 12
    q4["parts"][0]["rubric"][0]["points"] += 2
    with pytest.raises(QuestionRejected, match="'q4a' must be worth 10"):
        check_structure(_template("q4"), GeneratedQuestionDraft.model_validate(q4), set())


def test_structure_rejects_short_rubrics_and_parent_id_clashes() -> None:
    """A rubric needs 3 to 5 items, and a stimulus id may not reuse the parent's."""
    q4 = drafts(LECTURE_ID)["q4"]
    q4["parts"][0]["rubric"] = q4["parts"][0]["rubric"][:1]
    q4["parts"][0]["rubric"][0]["points"] = 10
    with pytest.raises(QuestionRejected, match="needs 3 to 5 rubric items, got 1"):
        check_structure(_template("q4"), GeneratedQuestionDraft.model_validate(q4), set())
    with pytest.raises(QuestionRejected, match="s1"):
        check_structure(_template("q1"), _draft("q1"), {"s1"})


def test_grounding_keeps_only_quotes_found_in_their_segment() -> None:
    """A quote in its excerpt gets the excerpt's timestamp; another segment's is cleared."""
    q4 = _draft("q4")
    grounded = ground_parts(q4.parts, [EXCERPT])
    assert count_citations(grounded) == 1
    assert grounded[0].grounding is not None and grounded[0].grounding.timestamp == "01:10"

    other = EXCERPT.model_copy(update={"segment_index": 1})
    with pytest.raises(QuestionRejected, match="word for word"):
        ground_parts(q4.parts, [other])
    cleared = ground_parts(q4.parts, [])
    assert (cleared[0].grounding, count_citations(cleared)) == (None, 0)


def test_no_copy_uses_five_word_containment() -> None:
    """A stem lifted from a past exam is a copy; a short shared phrase is not."""
    past = [phrases(PAST_EXAM)]
    with pytest.raises(QuestionRejected, match="past exam"):
        check_no_copy(_draft("q4", prompt=COPIED_PROMPT), past)
    check_no_copy(_draft("q4", prompt="A thief carries a bag through a new city tonight"), past)
    assert phrases("one two three four") == set()


def test_no_copy_reads_options_and_text_stimuli() -> None:
    """A copied scenario in a text stimulus or a choice option is a copy too."""
    past = [phrases(PAST_EXAM)]
    story = {"id": "t9", "kind": "text", "title": "Story", "body": COPIED_PROMPT}
    with pytest.raises(QuestionRejected, match="past exam"):
        check_no_copy(_draft("q4", prompt="Answer", stimuli=[story]), past)
    q3 = drafts(LECTURE_ID)["q3"]
    q3["prompt"] = "Answer"
    q3["parts"][1]["options"] = [COPIED_PROMPT, "two", "three"]
    with pytest.raises(QuestionRejected, match="past exam"):
        check_no_copy(GeneratedQuestionDraft.model_validate(q3), past)


def test_no_copy_ignores_drafts_too_short_to_judge() -> None:
    """Three copied phrases (seven words) are below ``MIN_NO_COPY_NGRAMS``: not a copy."""
    short = "carries a bag with capacity five and"
    assert len(phrases(short)) < MIN_NO_COPY_NGRAMS
    check_no_copy(_draft("q4", prompt=short), [phrases(PAST_EXAM)])


def test_drop_parts_keeps_containers_and_clears_choose_k() -> None:
    """Dropping a sub-part shrinks its container; one part left ends the choose rule."""
    q1 = _draft("q1").parts
    kept = drop_parts(q1, None, {"q1a2"})
    assert kept is not None
    container = kept[0][0]
    assert ([s.id for s in container.sub_parts], container.points) == (["q1a1"], 6)

    q3 = _draft("q3").parts
    assert drop_parts(q3, 1, {"q3a"}) == ([q3[1]], None)
    assert drop_parts([PartSpec.model_validate(q3[0].model_dump())], None, {"q3a"}) is None


def test_drop_parts_keeps_the_exact_points() -> None:
    """Points with three decimals are not rounded, so the container stays valid when read back."""
    container = _draft("q1").parts[0]
    subs = [container.sub_parts[0].model_copy(update={"id": f"s{n}"}) for n in range(3)]
    for sub, points in zip(subs, (3.333, 3.333, 3.334), strict=True):
        sub.points = points
    part = container.model_copy(update={"points": 10.0, "sub_parts": subs})

    kept = drop_parts([part], None, {"s2"})

    assert kept is not None
    [smaller] = kept[0]
    assert smaller.points == pytest.approx(6.666)
    assert PartSpec.model_validate(smaller.model_dump()) == smaller


@pytest.mark.parametrize(
    ("titles", "expected"),
    [
        ([], 1),
        (["Moed A"], 2),
        ([DEFAULT_TITLE.format(number=2)], 3),
        ([DEFAULT_TITLE.format(number=10), DEFAULT_TITLE.format(number=9), "Moed A"], 11),
    ],
    ids=["first", "after-a-custom-title", "after-a-delete", "highest-not-newest"],
)
def test_default_title_follows_the_highest_number(titles: list[str], expected: int) -> None:
    """A deleted exam never makes the next one repeat a title that is still in use."""
    assert next_default_title(titles) == DEFAULT_TITLE.format(number=expected)


def test_double_solve_targets_skip_solver_and_rubric_parts() -> None:
    """Only choice and final parts without a backend solver are solved again."""
    assert double_solve_targets(_template("q1")) == []
    assert double_solve_targets(_template("q3")) == ["q3a", "q3b"]


def test_survival_threshold() -> None:
    """Half the template's questions, rounded up, must survive."""
    spec = ExamTemplateSpec.model_validate(SPEC)
    assert required_questions(spec) == 2
    three = spec.model_copy(update={"questions": spec.questions[2:]})
    assert required_questions(three) == 1
