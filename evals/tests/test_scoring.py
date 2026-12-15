"""The scorers on passing and failing inputs: each check must catch its own failure."""

from dataclasses import replace

import pytest
from app.job_payloads import AskLectureResult, CitationPublic
from app.seed import ALG_TEMPLATE
from kitzur_contracts.enums import SpeakerRole
from kitzur_contracts.questions import PartGrounding
from kitzur_contracts.templates import ExamTemplateSpec, SolverKind

from evals.scoring import AskEvidence, AskMetric, is_hebrew_text, lectures_shown, score_ask
from evals.scoring_exam import MockExamEvidence, MockExamMetric, TemplateMetric, score_template
from evals.scoring_exam import score_mock_exam as score_exam
from evals.types import AskCase

SEGMENT = "תכונת החתך: נחלק את הצמתים לשתי קבוצות S ו-V פחות S."
SEGMENTS = {(1, 0): SEGMENT, (2, 0): "קוד הופמן הוא חמדני."}
FILES = {1: "alg-lecture-02.transcript.md", 2: "alg-lecture-03.transcript.md"}
SUPPORTED = AskCase(
    id="cut",
    question="מהי תכונת החתך?",
    expected_supported=True,
    expected_lectures=["alg-lecture-02.transcript.md"],
)
UNSUPPORTED = AskCase(id="rb", question="מה זה עץ אדום-שחור?", expected_supported=False)
GOLDEN = ExamTemplateSpec.model_validate_json(ALG_TEMPLATE.read_text("utf-8"))


def _citation(quote: str = "נחלק את הצמתים", lecture_id: int = 1) -> CitationPublic:
    """Build a resolved citation of segment 0 of a lecture."""
    return CitationPublic(
        lecture_id=lecture_id,
        lecture_title="שיעור",
        seg_index=0,
        start_sec=0,
        end_sec=1,
        speaker=SpeakerRole.LECTURER,
        quote=quote,
    )


def _answer(
    answer: str = "לפי תכונת החתך, הקשת הקלה ביותר בחתך שייכת לעץ.", **kw
) -> AskLectureResult:
    """Build a supported answer with one valid citation unless overridden, without validation."""
    fields = {
        "supported": True,
        "answer": answer,
        "citations": [_citation()],
        "general_answer": None,
    }
    return AskLectureResult.model_construct(**(fields | kw))


def _refusal(**kw) -> AskLectureResult:
    """Build a clean refusal unless overridden, without validation (as a pipeline bug would)."""
    fields = {
        "supported": False,
        "answer": None,
        "citations": [],
        "general_answer": "הנושא לא נלמד בהרצאות. באופן כללי, זה עץ חיפוש מאוזן.",
    }
    return AskLectureResult.model_construct(**(fields | kw))


def _ask(case: AskCase, result: AskLectureResult | None, shown: set[str] | None = None) -> dict:
    """Score one answer against the shared segments."""
    lectures = frozenset({"alg-lecture-02.transcript.md"} if shown is None else shown)
    return score_ask(case, AskEvidence(result, lectures, SEGMENTS))


@pytest.mark.parametrize(
    ("text", "hebrew"),
    [
        ("BFS מבקר בצמתים לפי שכבות, וזמן הריצה הוא O(n log n).", True),
        ("עץ פורש מינימלי, MST, נבנה עם Prim או Kruskal.", True),
        ("BFS visits nodes layer by layer using a queue.", False),
        ("The cut property says the lightest edge is in every MST, כן.", False),
        ("O(1) 42", False),
        ("", False),
    ],
)
def test_hebrew_text(text: str, hebrew: bool) -> None:
    """Hebrew with English CS terms passes; English, or no letters at all, does not."""
    assert is_hebrew_text(text) is hebrew


def test_supported_answer_scores_full_marks() -> None:
    """A grounded Hebrew answer from the right lecture passes every check that applies."""
    assert _ask(SUPPORTED, _answer()) == {
        AskMetric.SUPPORT_ACCURACY: 1.0,
        AskMetric.CITATION_VALIDITY: 1.0,
        AskMetric.RETRIEVAL_HIT_RATE: 1.0,
        AskMetric.HEBREW_RATE: 1.0,
    }


@pytest.mark.parametrize(
    "citations",
    [
        [_citation(quote="ציטוט שלא נאמר בהרצאה")],
        [_citation(), _citation(quote="קוד הופמן", lecture_id=1)],
        [_citation(lecture_id=9)],
        [],
    ],
    ids=["invented-quote", "one-bad-of-two", "unknown-segment", "no-citation"],
)
def test_bad_citations_fail_citation_validity(citations: list[CitationPublic]) -> None:
    """Every quote is checked again in the stored segment, not trusted from the pipeline."""
    assert _ask(SUPPORTED, _answer(citations=citations))[AskMetric.CITATION_VALIDITY] == 0.0


def test_retrieval_miss_and_english_answer_are_caught() -> None:
    """The wrong lecture shown, or an English answer, each fail their own metric only."""
    english = _ask(SUPPORTED, _answer(answer="The lightest edge crossing a cut is in the MST."))
    missed = _ask(SUPPORTED, _answer(), shown={"alg-lecture-03.transcript.md"})

    assert english[AskMetric.HEBREW_RATE] == 0.0 and english[AskMetric.CITATION_VALIDITY] == 1.0
    assert missed[AskMetric.RETRIEVAL_HIT_RATE] == 0.0 and missed[AskMetric.HEBREW_RATE] == 1.0


def test_clean_refusal_scores_full_marks() -> None:
    """An unsupported question answered generally, without citations, passes."""
    assert _ask(UNSUPPORTED, _refusal(), shown=set()) == {
        AskMetric.SUPPORT_ACCURACY: 1.0,
        AskMetric.REFUSAL_CLEANLINESS: 1.0,
        AskMetric.HEBREW_RATE: 1.0,
    }


@pytest.mark.parametrize(
    "result",
    [
        _refusal(citations=[_citation()]),
        _refusal(answer="תשובה מההרצאה"),
        _refusal(general_answer="   "),
        _answer(),
    ],
    ids=["leaky-citation", "leaky-answer", "empty-general", "claims-support"],
)
def test_leaky_refusals_fail(result: AskLectureResult) -> None:
    """A refusal that still cites, answers from lectures or says nothing is not clean."""
    assert _ask(UNSUPPORTED, result)[AskMetric.REFUSAL_CLEANLINESS] == 0.0


def test_failed_job_scores_zero_on_what_applies() -> None:
    """A failed job (no answer, nothing shown to the model) fails every metric of the case."""
    assert set(_ask(SUPPORTED, None, shown=set()).values()) == {0.0}
    assert set(_ask(UNSUPPORTED, None, shown=set()).values()) == {0.0}


def test_lectures_shown_finds_cut_excerpts() -> None:
    """An excerpt trimmed with ``...`` is still traced to its lecture."""
    shown = lectures_shown(["...את הצמתים לשתי קבוצות...", "לא מופיע בשום מקום"], SEGMENTS, FILES)
    assert shown == {"alg-lecture-02.transcript.md"}


def test_golden_template_matches_itself() -> None:
    """The golden template scores 1 on every template metric."""
    assert set(score_template(GOLDEN, GOLDEN).values()) == {1.0}
    assert set(score_template(GOLDEN, GOLDEN)) == set(TemplateMetric)


def _edited(update: dict, question: int = 0) -> ExamTemplateSpec:
    """Return the golden template with one question's fields replaced."""
    questions = list(GOLDEN.questions)
    questions[question] = questions[question].model_copy(update=update)
    return GOLDEN.model_copy(update={"questions": questions})


def test_wrong_points_cap_choose_k_and_sharing_are_caught() -> None:
    """Each structural change fails its own metric."""
    cap = score_template(GOLDEN.model_copy(update={"cap_points": 90.0}), GOLDEN)
    points = score_template(_edited({"parts": GOLDEN.questions[0].parts[:1]}), GOLDEN)
    choose = score_template(_edited({"choose_k": None}, question=2), GOLDEN)
    shared = score_template(_edited({"shares_stimulus_with": None}, question=1), GOLDEN)
    fewer = score_template(GOLDEN.model_copy(update={"questions": GOLDEN.questions[:3]}), GOLDEN)

    assert cap[TemplateMetric.POINTS_AND_CAP_MATCH] == 0.0
    assert points[TemplateMetric.POINTS_AND_CAP_MATCH] == 0.0
    assert choose[TemplateMetric.CHOOSE_K_MATCH] == 0.0
    assert shared[TemplateMetric.SHARED_STIMULUS_MATCH] == 0.0
    assert fewer[TemplateMetric.QUESTION_COUNT_MATCH] == 0.0
    assert fewer[TemplateMetric.ANSWER_TYPE_ACCURACY] < 1.0


def test_answer_types_and_solver_kinds_are_compared_leaf_by_leaf() -> None:
    """Dropping solver kinds lowers recall; a missing template fails everything."""

    def strip(part):
        """Remove the solver kind from a part and its sub-parts."""
        subs = [strip(sub) for sub in part.sub_parts]
        return part.model_copy(update={"solver_kind": SolverKind.NONE, "sub_parts": subs})

    unsolved = _edited({"parts": [strip(part) for part in GOLDEN.questions[0].parts]})
    scores = score_template(unsolved, GOLDEN)

    assert 0.0 < scores[TemplateMetric.SOLVER_KIND_RECALL] < 1.0
    assert scores[TemplateMetric.ANSWER_TYPE_ACCURACY] == 1.0
    assert set(score_template(None, GOLDEN).values()) == {0.0}


def test_saved_mock_exam_scores_full_marks(exam_evidence: MockExamEvidence) -> None:
    """The offline mock exam is complete, structured, verified, grounded, original and Hebrew."""
    scores = score_exam(exam_evidence)
    assert set(scores) == set(MockExamMetric)
    assert set(scores.values()) == {1.0}


def _with_question(evidence: MockExamEvidence, index: int, **update) -> MockExamEvidence:
    """Return the evidence with one saved question's fields replaced."""
    questions = list(evidence.questions)
    questions[index] = questions[index].model_copy(update=update)
    return replace(evidence, questions=questions)


def test_ungrounded_question_is_caught(exam_evidence: MockExamEvidence) -> None:
    """A grounding whose quote is not in its segment does not count."""
    fake = PartGrounding(lecture_id=1, segment_index=0, quote="משפט שהמרצה מעולם לא אמר")
    parts = [
        part.model_copy(
            update={
                "grounding": fake,
                "sub_parts": [s.model_copy(update={"grounding": fake}) for s in part.sub_parts],
            }
        )
        for part in exam_evidence.questions[0].parts
    ]
    scores = score_exam(_with_question(exam_evidence, 0, parts=parts))
    assert scores[MockExamMetric.GROUNDING_RATE] == 0.75


def test_copied_past_exam_wording_is_caught(exam_evidence: MockExamEvidence) -> None:
    """A stem lifted from a past exam fails the backend's own no-copy check."""
    copied = exam_evidence.past_exam_texts[0]
    scores = score_exam(_with_question(exam_evidence, 1, prompt=copied))
    assert scores[MockExamMetric.NO_COPY_PASS_RATE] == 0.75


def test_english_stem_is_caught(exam_evidence: MockExamEvidence) -> None:
    """A question written in English lowers the Hebrew rate."""
    english = "Compute the maximum value the drone can carry."
    scores = score_exam(_with_question(exam_evidence, 0, prompt=english))
    assert scores[MockExamMetric.HEBREW_RATE] == 0.75


def test_broken_structure_is_caught(exam_evidence: MockExamEvidence) -> None:
    """Wrong totals, a wrong counting rule or a lost shared stimulus fail the structure."""
    exam = exam_evidence.exam
    assert exam is not None
    total = replace(exam_evidence, exam=exam.model_copy(update={"total_points": 100.0}))
    choose = _with_question(exam_evidence, 2, choose_k=None)
    unlinked = _with_question(exam_evidence, 1, shared_stimulus_from_id=None)

    for evidence in (total, choose, unlinked):
        assert score_exam(evidence)[MockExamMetric.STRUCTURE_MATCH] == 0.0


def test_missing_solver_key_and_missing_exam_are_caught(exam_evidence: MockExamEvidence) -> None:
    """A solver part without a key lowers the verified rate; no exam scores zero."""
    first = exam_evidence.questions[0]
    parts = [
        part.model_copy(
            update={"sub_parts": [s.model_copy(update={"final_key": None}) for s in part.sub_parts]}
        )
        for part in first.parts
    ]
    keyless = score_exam(_with_question(exam_evidence, 0, parts=parts))
    empty = score_exam(replace(exam_evidence, exam=None, questions=[]))

    assert 0.0 < keyless[MockExamMetric.SOLVER_VERIFIED_RATE] < 1.0
    assert set(empty.values()) == {0.0}
