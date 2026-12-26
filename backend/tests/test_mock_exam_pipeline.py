"""Stage 3.8a: the generate-mock-exam pipeline, from a confirmed template to a saved exam."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.mock_exams import ExamWarningCode
from kitzur_contracts.stimuli import TableStimulus
from sqlalchemy import Engine
from sqlmodel import Session, col, select

from app.job_payloads import GenerateMockExamInput
from app.models.job import JobKind
from app.models.mock_exam import MockExam, MockExamQuestion
from app.pipelines.mock_exam.pipeline import generate_mock_exam
from app.pipelines.registry import Context
from app.queue.enqueue import JobRequest, claim, enqueue
from app.queue.errors import LeaseLost
from app.queue.recovery import sweep_expired
from app.queue.settings import QueueSettings
from app.queue.transitions import complete
from tests.answer_keys import KEY_FIELDS, field_names
from tests.app_helpers import engine_of
from tests.conftest import FakeClock
from tests.fake_ai import fake, use_ai
from tests.mock_exam_helpers import (
    COPIED_PROMPT,
    SOLVED,
    TEMPLATE_CAP,
    TEMPLATE_TOTAL,
    ExamAI,
    drafts,
    generate,
    generated,
    grounding,
    happy_ai,
    setup_course,
    solved,
)
from tests.queue_helpers import job_events

GENERATE = "/exams/generate-question"
SOLVE = "/exams/solve-parts"
LEASE_SECONDS = 60
TIMEOUT_SECONDS = 300


def _questions(engine: Engine) -> list[MockExamQuestion]:
    """Return every saved mock exam question in id order."""
    with Session(engine) as session:
        return list(session.exec(select(MockExamQuestion).order_by(col(MockExamQuestion.id))))


def _exams(engine: Engine) -> list[MockExam]:
    """Return every saved mock exam."""
    with Session(engine) as session:
        return list(session.exec(select(MockExam)))


def _types(engine: Engine, job_id: int) -> list[str]:
    """Return a job's event types in order."""
    return [kind for _, kind, _ in job_events(engine, job_id)]


def _wrong_structure(lecture_id: int, question_id: str) -> dict[str, Any]:
    """Return a draft with the wrong counting rule for ``question_id``."""
    return {**drafts(lecture_id)[question_id], "choose_k": 1}


def _disagreeing_q3(valid: dict[str, dict[str, Any]]) -> ExamAI:
    """An AI whose independent solver always disagrees with q3a's key."""
    disagree = [
        {"part_id": "q3a", "answer_type": "final", "final_key": {"format": "number", "value": 4}},
        SOLVED["q3"][1],
    ]
    generate_bodies = [generated(valid[q]) for q in ("q1", "q2", "q3", "q3", "q3", "q4")]
    return ExamAI(generate_bodies, [solved(SOLVED["q2"]), *[solved(disagree)] * 3])


def test_full_generation_saves_four_questions_with_a_shared_table(
    client: TestClient, course_id: int
) -> None:
    """Every question passes; q2 points at q1's row, keys stay solver keys, groundings resolve."""
    lecture_id = setup_course(client, course_id)
    ai = happy_ai(lecture_id)

    job = generate(client, course_id, ai)

    assert job["status"] == "done", job["error"]
    engine = engine_of(client)
    [exam] = _exams(engine)
    assert job["result"] == {"mock_exam_id": exam.id}
    assert (exam.title, exam.total_points, exam.cap_points) == (
        "מבחן לדוגמה #1",
        TEMPLATE_TOTAL,
        TEMPLATE_CAP,
    )
    assert exam.warnings == []
    q1, q2, q3, q4 = _questions(engine)
    assert [q.position for q in (q1, q2, q3, q4)] == [1, 2, 3, 4]
    assert q2.shared_stimulus_from_id == q1.id and q1.shared_stimulus_from_id is None
    [table] = q1.stimuli
    assert isinstance(table, TableStimulus) and table.caption == "W = 5"
    value, items = q1.parts[0].sub_parts
    assert value.final_key is not None and value.final_key.model_dump()["value"] == 7
    assert items.final_key is not None and items.final_key.model_dump()["items"] == ["A", "B"]
    assert items.grounding is not None and items.grounding.timestamp == "00:00"
    assert q3.choose_k == 1 and q3.points == 5
    events = job_events(engine, job["id"])
    assert events[-1][1:] == (
        "mock_exam_saved",
        {"mock_exam_id": exam.id, "questions_saved": 4, "questions_total": 4, "warnings": 0},
    )
    assert events[2][1:] == ("exam_plan_built", {"total_questions": 4, "template_id": 1})
    modes = [data["mode"] for _, kind, data in events if kind == "ai_request_sent"]
    assert modes.count("exam_solve") == 2 and modes.count("exam_question") == 4


def test_solver_never_sees_keys_and_gets_the_parent_table(
    client: TestClient, course_id: int
) -> None:
    """The second solve gets public parts only, plus the shared parent's stem and table."""
    lecture_id = setup_course(client, course_id)
    ai = happy_ai(lecture_id)
    generate(client, course_id, ai)

    first_solve, unshared = ai.bodies(SOLVE)
    parents = (first_solve["parent_prompt"], unshared["parent_prompt"])
    assert parents == (drafts(lecture_id)["q1"]["prompt"], None)
    assert [s["id"] for s in first_solve["stimuli"]] == ["s1"]
    assert first_solve["target_part_ids"] == ["q2a"]
    assert not field_names(first_solve["parts"]) & KEY_FIELDS
    parent = ai.bodies(GENERATE)[1]["parent_context"]
    assert parent["template_question_id"] == "q1" and parent["stimuli"][0]["id"] == "s1"


def test_solver_mismatch_is_retried_with_feedback(client: TestClient, course_id: int) -> None:
    """A wrong knapsack value fails solver verification; the retry carries the reason."""
    lecture_id = setup_course(client, course_id)
    wrong = drafts(lecture_id)["q1"]
    wrong["parts"][0]["sub_parts"][0]["final_key"]["value"] = 8
    ai = happy_ai(lecture_id, {"q1": [wrong]})

    job = generate(client, course_id, ai)

    assert job["status"] == "done"
    retried = [d for _, k, d in job_events(engine_of(client), job["id"]) if k == "question_retried"]
    assert [(d["question_id"], d["retry"]) for d in retried] == [("q1", 1)]
    assert "knapsack_01_value" in retried[0]["reason"]
    assert "knapsack_01_value" in ai.bodies(GENERATE)[1]["retry_feedback"]


def test_double_solve_mismatch_drops_the_part_on_the_last_attempt(
    client: TestClient, course_id: int
) -> None:
    """q3a keeps disagreeing: it is retried twice, then dropped and choose_k cleared."""
    lecture_id = setup_course(client, course_id)
    valid = drafts(lecture_id)
    valid["q3"]["parts"][1]["grounding"] = grounding(lecture_id)
    ai = _disagreeing_q3(valid)

    job = generate(client, course_id, ai)

    assert job["status"] == "done"
    engine = engine_of(client)
    q3 = _questions(engine)[2]
    assert ([p.id for p in q3.parts], q3.choose_k, q3.points) == (["q3b"], None, 5)
    [exam] = _exams(engine)
    [warning] = exam.warnings
    assert (warning.code, warning.question_id, warning.part_id) == (
        ExamWarningCode.PART_DROPPED_DOUBLE_SOLVE,
        "q3",
        "q3a",
    )
    assert _types(engine, job["id"]).count("question_retried") == 2


def test_dropping_the_only_grounded_part_drops_the_question(
    client: TestClient, course_id: int
) -> None:
    """q3b has no grounding, so once q3a is dropped q3 is ungrounded and is not saved."""
    lecture_id = setup_course(client, course_id)
    ai = _disagreeing_q3(drafts(lecture_id))

    job = generate(client, course_id, ai)

    assert job["status"] == "done"
    engine = engine_of(client)
    assert [q.template_question_id for q in _questions(engine)] == ["q1", "q2", "q4"]
    [exam] = _exams(engine)
    dropped = [w for w in exam.warnings if w.question_id == "q3"]
    assert [w.code for w in dropped] == [ExamWarningCode.QUESTION_DROPPED_VERIFICATION]
    assert "word for word" in dropped[0].detail
    verified = [d for _, k, d in job_events(engine, job["id"]) if k == "question_verified"]
    assert all(d["citations"] >= 1 for d in verified)


def test_failed_parent_skips_its_dependent_and_saves_a_partial_exam(
    client: TestClient, course_id: int
) -> None:
    """q1 fails every attempt, so q2 is skipped; half the questions survive and the cap drops."""
    lecture_id = setup_course(client, course_id)
    valid = drafts(lecture_id)
    broken = generated(_wrong_structure(lecture_id, "q1"))
    ai = ExamAI(
        [broken] * 3 + [generated(valid["q3"]), generated(valid["q4"])], [solved(SOLVED["q3"])]
    )

    job = generate(client, course_id, ai)

    assert job["status"] == "done", job["error"]
    engine = engine_of(client)
    [exam] = _exams(engine)
    assert (exam.total_points, exam.cap_points) == (15, 15)
    assert [(w.code, w.question_id) for w in exam.warnings] == [
        (ExamWarningCode.QUESTION_DROPPED_VERIFICATION, "q1"),
        (ExamWarningCode.QUESTION_SKIPPED_PARENT_FAILED, "q2"),
        (ExamWarningCode.CAP_ADJUSTED, "q1"),
    ]
    assert [q.template_question_id for q in _questions(engine)] == ["q3", "q4"]
    assert _types(engine, job["id"]).count("question_dropped") == 2
    assert all("q2" not in str(body["template_question"]["id"]) for body in ai.bodies(GENERATE))


def test_fewer_than_half_fails_the_job_and_saves_nothing(
    client: TestClient, course_id: int
) -> None:
    """Only q4 survives (1 of 4, below 2): the job fails for good and no exam row exists."""
    lecture_id = setup_course(client, course_id)
    broken_q1 = generated(_wrong_structure(lecture_id, "q1"))
    broken_q3 = generated({**drafts(lecture_id)["q3"], "choose_k": None})
    ai = ExamAI([broken_q1] * 3 + [broken_q3] * 3 + [generated(drafts(lecture_id)["q4"])], [])

    job = generate(client, course_id, ai)

    assert job["status"] == "failed"
    assert job["error"] == "Only 1 of 4 questions passed verification; at least 2 are needed"
    assert _exams(engine_of(client)) == [] and _questions(engine_of(client)) == []


def test_copied_past_exam_wording_is_rejected(client: TestClient, course_id: int) -> None:
    """A q4 stem lifted from the past exam is sent back; the new wording passes."""
    lecture_id = setup_course(client, course_id)
    copy = {**drafts(lecture_id)["q4"], "prompt": COPIED_PROMPT}
    ai = happy_ai(lecture_id, {"q4": [copy]})

    job = generate(client, course_id, ai)

    assert job["status"] == "done"
    assert "past exam" in ai.bodies(GENERATE)[-1]["retry_feedback"]
    assert _questions(engine_of(client))[3].prompt == drafts(lecture_id)["q4"]["prompt"]


def test_invented_quote_is_rejected_and_the_retry_is_grounded(
    client: TestClient, course_id: int
) -> None:
    """A q4 grounding whose quote is not in the excerpt is the only one: the draft is retried."""
    lecture_id = setup_course(client, course_id)
    invented = drafts(lecture_id)["q4"]
    invented["parts"][0]["grounding"]["quote"] = "words the lecturer never said"
    ai = happy_ai(lecture_id, {"q4": [invented]})

    job = generate(client, course_id, ai)

    assert job["status"] == "done"
    assert "word for word" in ai.bodies(GENERATE)[-1]["retry_feedback"]
    grounding = _questions(engine_of(client))[3].parts[0].grounding
    assert grounding is not None and grounding.quote == "knapsack dynamic programming"


def test_second_generation_while_one_is_active_is_409(client: TestClient, course_id: int) -> None:
    """One generation per course at a time, named in the 409."""
    setup_course(client, course_id)
    use_ai(client, ExamAI([], []))
    url = f"/courses/{course_id}/mock-exams/generate"
    assert client.post(url, json={"title": "Practice run"}).status_code == 202
    second = client.post(url)
    assert second.status_code == 409
    assert second.json() == {"detail": "A mock exam for this course is already being generated"}


@pytest.mark.parametrize("confirm", [False, None])
def test_generation_needs_a_confirmed_template(
    client: TestClient, course_id: int, confirm: bool | None
) -> None:
    """No template, or an unconfirmed one, is a 422 before any job is queued."""
    if confirm is not None:
        setup_course(client, course_id, confirm=confirm)
    response = client.post(f"/courses/{course_id}/mock-exams/generate")
    assert response.status_code == 422
    assert client.get("/jobs", params={"kind": "generate_mock_exam"}).json() == []


def test_lost_lease_saves_no_exam(client: TestClient, course_id: int) -> None:
    """A worker whose lease expired before completing never writes the exam."""
    lecture_id = setup_course(client, course_id)
    engine, clock = engine_of(client), FakeClock()
    settings = QueueSettings(lease_seconds=LEASE_SECONDS)
    request = JobRequest(JobKind.GENERATE_MOCK_EXAM, GenerateMockExamInput(), course_id, True)
    enqueue(engine, request, settings, clock)
    stale = claim(engine, "w1", settings, clock)
    assert stale is not None
    ai = happy_ai(lecture_id)
    ctx = Context(engine, stale, lambda: fake(ai), settings, clock, TIMEOUT_SECONDS)
    done = generate_mock_exam(ctx)
    clock.advance(LEASE_SECONDS + 1)
    assert sweep_expired(engine, settings, clock, lambda _: True) == 1

    with pytest.raises(LeaseLost):
        complete(engine, stale, done, clock)

    assert _exams(engine) == [] and _questions(engine) == []
