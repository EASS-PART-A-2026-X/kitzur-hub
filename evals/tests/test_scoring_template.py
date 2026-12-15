"""The template scorer against the golden Algorithms 1 template: each check catches its miss."""

from app.seed import ALG_TEMPLATE
from kitzur_contracts.templates import ExamTemplateSpec, SolverKind, TemplatePart

from evals.scoring_template import TemplateMetric, score_template

GOLDEN = ExamTemplateSpec.model_validate_json(ALG_TEMPLATE.read_text("utf-8"))


def _edited(update: dict, question: int = 0) -> ExamTemplateSpec:
    """Return the golden template with one question's fields replaced."""
    questions = list(GOLDEN.questions)
    questions[question] = questions[question].model_copy(update=update)
    return GOLDEN.model_copy(update={"questions": questions})


def test_golden_template_matches_itself() -> None:
    """The golden template scores 1 on every template metric."""
    scores = score_template(GOLDEN, GOLDEN)
    assert set(scores) == set(TemplateMetric)
    assert set(scores.values()) == {1.0}


def test_wrong_points_cap_choose_k_and_sharing_are_caught() -> None:
    """Each structural change fails its own metric."""
    cap = score_template(GOLDEN.model_copy(update={"cap_points": 90.0}), GOLDEN)
    duration = score_template(GOLDEN.model_copy(update={"duration_minutes": 90}), GOLDEN)
    points = score_template(_edited({"parts": GOLDEN.questions[0].parts[:1]}), GOLDEN)
    choose = score_template(_edited({"choose_k": None}, question=2), GOLDEN)
    shared = score_template(_edited({"shares_stimulus_with": None}, question=1), GOLDEN)
    fewer = score_template(GOLDEN.model_copy(update={"questions": GOLDEN.questions[:3]}), GOLDEN)

    assert cap[TemplateMetric.POINTS_AND_CAP_MATCH] == 0.0
    assert duration[TemplateMetric.POINTS_AND_CAP_MATCH] == 0.0
    assert points[TemplateMetric.POINTS_AND_CAP_MATCH] == 0.0
    assert choose[TemplateMetric.CHOOSE_K_MATCH] == 0.0
    assert shared[TemplateMetric.SHARED_STIMULUS_MATCH] == 0.0
    assert fewer[TemplateMetric.QUESTION_COUNT_MATCH] == 0.0
    assert fewer[TemplateMetric.ANSWER_TYPE_ACCURACY] < 1.0


def test_shared_stimulus_is_graded_on_structure_not_id_spelling() -> None:
    """Renaming every question id keeps the sharing; pointing at another question breaks it."""
    renamed = GOLDEN.model_copy(
        update={
            "questions": [
                q.model_copy(
                    update={
                        "id": q.id.upper(),
                        "shares_stimulus_with": q.shares_stimulus_with
                        and q.shares_stimulus_with.upper(),
                    }
                )
                for q in GOLDEN.questions
            ]
        }
    )
    wrong = _edited({"shares_stimulus_with": "q3"}, question=3)

    assert score_template(renamed, GOLDEN)[TemplateMetric.SHARED_STIMULUS_MATCH] == 1.0
    assert score_template(wrong, GOLDEN)[TemplateMetric.SHARED_STIMULUS_MATCH] == 0.0


def test_an_invented_extra_leaf_lowers_answer_type_accuracy() -> None:
    """A part the golden template does not have counts as a miss, not as nothing."""
    last = GOLDEN.questions[2].parts[-1]
    extra = last.model_copy(update={"id": "q3x", "label": "ד"})
    padded = _edited({"parts": [*GOLDEN.questions[2].parts, extra]}, question=2)

    scores = score_template(padded, GOLDEN)

    assert scores[TemplateMetric.ANSWER_TYPE_ACCURACY] < 1.0
    assert scores[TemplateMetric.SOLVER_KIND_RECALL] == 1.0


def test_answer_types_and_solver_kinds_are_compared_leaf_by_leaf() -> None:
    """Dropping solver kinds lowers recall; a missing template fails everything."""

    def strip(part: TemplatePart) -> TemplatePart:
        """Remove the solver kind from a part and its sub-parts."""
        subs = [strip(sub) for sub in part.sub_parts]
        return part.model_copy(update={"solver_kind": SolverKind.NONE, "sub_parts": subs})

    unsolved = _edited({"parts": [strip(part) for part in GOLDEN.questions[0].parts]})
    scores = score_template(unsolved, GOLDEN)

    assert 0.0 < scores[TemplateMetric.SOLVER_KIND_RECALL] < 1.0
    assert scores[TemplateMetric.ANSWER_TYPE_ACCURACY] == 1.0
    assert set(score_template(None, GOLDEN).values()) == {0.0}
