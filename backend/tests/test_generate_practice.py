"""On-demand practice generation: the route, and the pipeline that only ever adds questions."""

from datetime import UTC, datetime
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient
from kitzur_contracts.card_quality import OFFLINE_CHOICE_OPTIONS
from kitzur_contracts.enums import QuestionSource
from sqlalchemy import Engine
from sqlmodel import Session, col, select

from app.ai_lecture import LECTURE_CARDS_PATH
from app.models.lecture_analysis import RadarHit
from app.models.question import Question
from tests.app_helpers import engine_of
from tests.fake_ai import use_ai
from tests.lecture_analysis_helpers import (
    CARDS,
    LECTURER,
    QUIET,
    TRANSCRIPT,
    LectureAI,
    add_transcript,
    cards,
    choice_card,
    hit,
)
from tests.queue_helpers import job_events

TWO_CARDS = {"count": 2}
OTHER_COURSE = {"name": "אחר", "code": "OTHER-1", "semester": "2027A"}
# Long segments overflow one card call's text budget, so only part of the lecture is sent.
LONG_TEXT_CHARS = 1900
LONG_SEGMENTS = 20
# A radar hit near the end, past what the budget holds in time order.
HIT_SEGMENT = 15


def _ai(items: list[dict] | None = None) -> LectureAI:
    """Return a fake AI that answers one cards call with ``items`` (``CARDS`` by default)."""
    return LectureAI([], [], [cards(CARDS if items is None else items)])


def _generate(
    client: TestClient, course_id: int, ai: LectureAI, body: dict[str, Any]
) -> dict[str, Any]:
    """Post a generation, run one worker cycle and return the finished job."""
    use_ai(client, ai)
    response = client.post(f"/courses/{course_id}/practice/generate", json=body)
    assert response.status_code == 202, response.text
    assert isinstance(client.app, FastAPI)
    assert client.app.state.services.workers.run_once("test-w1") is True
    return client.get(f"/jobs/{response.json()['id']}").json()


def _questions(engine: Engine) -> list[Question]:
    """Return every question by id."""
    with Session(engine) as session:
        return list(session.exec(select(Question).order_by(col(Question.id))))


def test_route_queues_a_typed_job(client: TestClient, course_id: int) -> None:
    """A valid request answers 202 with the generate-practice job and its input."""
    lecture_id = add_transcript(engine_of(client), course_id, TRANSCRIPT)
    use_ai(client, _ai())
    body = {"lecture_id": lecture_id, "count": 5}

    response = client.post(f"/courses/{course_id}/practice/generate", json=body)

    assert response.status_code == 202, response.text
    job = response.json()
    assert (job["kind"], job["status"], job["course_id"]) == (
        "generate_practice",
        "queued",
        course_id,
    )
    assert job["input"] == body
    assert job["result"] is None


def test_unknown_course_or_lecture_is_404(client: TestClient, course_id: int) -> None:
    """A missing course, a missing lecture and another course's lecture are all 404."""
    use_ai(client, _ai())
    other = client.post("/courses", json=OTHER_COURSE).json()["id"]
    foreign = add_transcript(engine_of(client), other, TRANSCRIPT)

    assert client.post("/courses/99/practice/generate", json=TWO_CARDS).status_code == 404
    for lecture_id in (99, foreign):
        body = {**TWO_CARDS, "lecture_id": lecture_id}
        response = client.post(f"/courses/{course_id}/practice/generate", json=body)
        assert response.status_code == 404
        assert response.json() == {
            "detail": f"Lecture {lecture_id} not found in course {course_id}"
        }


def test_bad_body_or_empty_transcript_is_422(client: TestClient, course_id: int) -> None:
    """No count, a count out of range, an unknown field or no transcript are 422."""
    use_ai(client, _ai())
    empty = add_transcript(engine_of(client), course_id, [])
    url = f"/courses/{course_id}/practice/generate"
    for body in (
        {},
        {"count": 0},
        {"count": 21},
        {**TWO_CARDS, "answer_types": ["choice"]},
        {**TWO_CARDS, "extra": True},
    ):
        assert client.post(url, json=body).status_code == 422, body
    response = client.post(url, json={**TWO_CARDS, "lecture_id": empty})
    assert response.status_code == 422
    assert response.json() == {"detail": f"Lecture {empty} has no transcript to analyze"}


def test_one_active_generation_per_course(client: TestClient, course_id: int) -> None:
    """A second request while the first is queued is 409; another course is not blocked."""
    add_transcript(engine_of(client), course_id, TRANSCRIPT)
    use_ai(client, _ai())
    other = client.post("/courses", json=OTHER_COURSE).json()["id"]
    add_transcript(engine_of(client), other, TRANSCRIPT)

    first = client.post(f"/courses/{course_id}/practice/generate", json=TWO_CARDS)
    again = client.post(f"/courses/{course_id}/practice/generate", json=TWO_CARDS)
    elsewhere = client.post(f"/courses/{other}/practice/generate", json=TWO_CARDS)

    assert first.status_code == 202
    assert again.status_code == 409
    assert again.json() == {
        "detail": "Practice questions for this course are already being generated"
    }
    assert elsewhere.status_code == 202


def test_generation_adds_grounded_cards_and_keeps_existing_ones(
    client: TestClient, course_id: int
) -> None:
    """New cards are added beside manual and earlier pipeline cards, with exact events."""
    engine = engine_of(client)
    lecture_id = add_transcript(engine, course_id, TRANSCRIPT)
    manual = client.post(
        f"/courses/{course_id}/questions",
        json={"prompt": "ידני", "lecture_id": lecture_id, "parts": [CARDS[0]["part"]]},
    ).json()
    body = {"lecture_id": lecture_id, **TWO_CARDS}
    earlier_card = choice_card(3, "זמן הריצה הוא O(nW)", prompt="שאלה קודמת נפרדת")
    earlier = _generate(client, course_id, _ai([earlier_card]), body)
    assert earlier["status"] == "done", earlier["error"]
    ai = _ai()

    job = _generate(client, course_id, ai, body)

    assert job["status"] == "done", job["error"]
    saved = [q for q in _questions(engine) if q.id in job["result"]["question_ids"]]
    assert job["result"] == {"cards_saved": 2, "question_ids": [q.id for q in saved]}
    assert {q.source for q in saved} == {QuestionSource.LECTURE_PIPELINE}
    assert {q.lecture_id for q in saved} == {lecture_id}
    every = {q.id for q in _questions(engine)}
    assert {manual["id"], *earlier["result"]["question_ids"]} < every
    assert len(every) == 1 + 1 + 2
    grounding = saved[0].parts[0].grounding
    assert grounding is not None
    assert (grounding.lecture_id, grounding.segment_index, grounding.timestamp) == (
        lecture_id,
        3,
        "03:00",
    )
    assert grounding.quote == saved[0].source_quote == "זמן הריצה הוא O(nW)"
    events = [(kind, data) for _, kind, data in job_events(engine, job["id"])]
    assert events == [
        ("queued", {"position": 1}),
        ("attempt_started", {"attempt": 1}),
        ("ai_request_sent", {"model": "test", "mode": "lecture_cards"}),
        ("cards_written", {"cards": 2}),
        ("practice_generated", {"lecture_id": lecture_id, "cards_saved": 2}),
    ]
    [request] = ai.bodies(LECTURE_CARDS_PATH)
    assert request["count"] == 2
    assert not {"answer_types", "sections", "radar_hits"} & request.keys()
    assert [s["segment_index"] for s in request["segments"]] == [0, 1, 2, 3, 4]


def test_no_lecture_uses_the_newest_with_a_transcript(client: TestClient, course_id: int) -> None:
    """Without a lecture, the newest lecture that has segments is used."""
    engine = engine_of(client)
    lecture_id = add_transcript(engine, course_id, TRANSCRIPT)
    add_transcript(engine, course_id, [], title="ריק")

    job = _generate(client, course_id, _ai(), TWO_CARDS)

    assert job["status"] == "done", job["error"]
    assert {q.lecture_id for q in _questions(engine)} == {lecture_id}


def test_a_course_without_transcripts_is_rejected_upfront(
    client: TestClient, course_id: int
) -> None:
    """No lecture with segments returns 422 before queueing a job or burning rate-limit quota."""
    engine = engine_of(client)
    add_transcript(engine, course_id, [])
    ai = _ai()
    use_ai(client, ai)

    response = client.post(f"/courses/{course_id}/practice/generate", json=TWO_CARDS)

    error = f"Course {course_id} has no lecture transcript to practice from"
    assert response.status_code == 422
    assert response.json() == {"detail": error}
    assert ai.calls == [] and _questions(engine) == []
    assert client.get("/jobs").json() == []


def test_consecutive_generations_skip_duplicate_prompts(client: TestClient, course_id: int) -> None:
    """Generating twice with the same card skips prompts already saved for that lecture."""
    engine = engine_of(client)
    lecture_id = add_transcript(engine, course_id, TRANSCRIPT)
    body = {"lecture_id": lecture_id, **TWO_CARDS}

    first = _generate(client, course_id, _ai(CARDS[:1]), body)
    second = _generate(client, course_id, _ai(CARDS), body)

    assert first["result"]["cards_saved"] == 1
    assert second["result"]["cards_saved"] == 1
    assert len(_questions(engine)) == 2


def test_a_long_lecture_sends_its_radar_hits_first(client: TestClient, course_id: int) -> None:
    """A saved radar hit and its neighbours are sent even when the lecture is over budget."""
    engine = engine_of(client)
    rows = [
        (LECTURER, f"קטע {i:02d} על תכנות דינמי " + "א" * LONG_TEXT_CHARS)
        for i in range(LONG_SEGMENTS)
    ]
    lecture_id = add_transcript(engine, course_id, rows)
    with Session(engine) as session:
        session.add(
            RadarHit.model_validate(
                {
                    **hit(HIT_SEGMENT, f"קטע {HIT_SEGMENT}"),
                    "course_id": course_id,
                    "lecture_id": lecture_id,
                    "start_sec": 0.0,
                    "created_at": datetime.now(UTC),
                }
            )
        )
        session.commit()
    ai = _ai([choice_card(HIT_SEGMENT, f"קטע {HIT_SEGMENT}", prompt="מהו תכנות דינמי?")])

    job = _generate(client, course_id, ai, TWO_CARDS)

    assert job["status"] == "done", job["error"]
    [request] = ai.bodies(LECTURE_CARDS_PATH)
    sent = [s["segment_index"] for s in request["segments"]]
    assert {HIT_SEGMENT - 1, HIT_SEGMENT, HIT_SEGMENT + 1} <= set(sent)
    assert len(sent) < LONG_SEGMENTS


def test_small_talk_and_placeholder_cards_are_dropped(client: TestClient, course_id: int) -> None:
    """A card on the goodbye or with template options never reaches Practice."""
    engine = engine_of(client)
    add_transcript(engine, course_id, TRANSCRIPT)
    placeholder = choice_card(3, "זמן הריצה הוא O(nW)")
    placeholder["part"]["options"] = list(OFFLINE_CHOICE_OPTIONS)
    small_talk = choice_card(4, "להתראות בשבוע הבא", prompt="מה נאמר בסוף השיעור?")
    ungrounded = [choice_card(3, "ציטוט מומצא"), choice_card(70, "נוסחת הנסיגה")]

    job = _generate(
        client, course_id, _ai([*CARDS, placeholder, small_talk, *ungrounded]), TWO_CARDS
    )

    assert job["status"] == "done", job["error"]
    assert job["result"]["cards_saved"] == len(CARDS) == len(_questions(engine))


def test_repeated_cards_are_saved_once(client: TestClient, course_id: int) -> None:
    """Cards asking the same thing, up to case and spacing, become one practice question."""
    engine = engine_of(client)
    add_transcript(engine, course_id, TRANSCRIPT)
    quote = "זמן הריצה הוא O(nW)"
    prompts = ("מה זמן הריצה של DP?", "מה  זמן הריצה של dp?", "מהו פסאודו פולינומי?")

    job = _generate(
        client, course_id, _ai([choice_card(3, quote, prompt=text) for text in prompts]), TWO_CARDS
    )

    assert job["status"] == "done", job["error"]
    assert [q.prompt for q in _questions(engine)] == [prompts[0], prompts[2]]


def test_nothing_grounded_fails_and_saves_nothing(client: TestClient, course_id: int) -> None:
    """A card set without one grounded card fails the job with nothing written."""
    engine = engine_of(client)
    add_transcript(engine, course_id, QUIET)

    job = _generate(client, course_id, _ai([choice_card(0, "לא נאמר")]), TWO_CARDS)

    error = "No practice card is valid and quotes its transcript segment word for word"
    assert (job["status"], job["error"]) == ("failed", error)
    assert job_events(engine, job["id"])[-1][1:] == ("failed", {"reason": "ai_bad_output"})
    assert _questions(engine) == []


def test_ai_down_schedules_a_retry(client: TestClient, course_id: int) -> None:
    """An AI outage is retryable and saves nothing."""
    engine = engine_of(client)
    add_transcript(engine, course_id, TRANSCRIPT)
    down = b'{"type": "error", "detail": "down"}\n'

    job = _generate(client, course_id, LectureAI([], [], [down]), TWO_CARDS)

    assert job["status"] == "queued"
    assert job_events(engine, job["id"])[-1][1] == "retry_scheduled"
    assert _questions(engine) == []
